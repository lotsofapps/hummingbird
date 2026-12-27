{
  description = "V1 digital product distribution and entitlement platform";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";
    bun2nix = {
      url = "github:nix-community/bun2nix/3dd3c3385f34f20f597bb284916f5691c17e6cc5";
      inputs.nixpkgs.follows = "nixpkgs";
    };
  };

  outputs =
    { self, nixpkgs, bun2nix }:
    let
      lib = nixpkgs.lib;
      # Two Linux systems because a container image is a Linux artifact: an arm
      # laptop runs arm64 and the cloud runs amd64. aarch64-darwin stays for the
      # dev shell and the binary outputs. `scripts/stack.sh build` picks the
      # system from HB_IMAGE_PLATFORM and builds it in a Linux container.
      systems = [ "aarch64-darwin" "aarch64-linux" "x86_64-linux" ];
      forAllSystems = lib.genAttrs systems;
      # Bun 1.5.0 is not in nixpkgs 26.05 yet. Pin its release archives here so
      # the runtime, the dev shell and the package build all use one version.
      bunSources = pkgs: {
        "aarch64-darwin" = pkgs.fetchurl {
          url = "https://github.com/oven-sh/bun/releases/download/bun-v1.5.0/bun-darwin-aarch64.zip";
          hash = "sha256-8ZTCyXwYzzseVbW+hrzG8x2PthThltomaYbfRAJ+bmc=";
        };
        "aarch64-linux" = pkgs.fetchurl {
          url = "https://github.com/oven-sh/bun/releases/download/bun-v1.5.0/bun-linux-aarch64.zip";
          hash = "sha256-JPAjC8twdHz0iSAZeiK6TgV9Z2NjgaOnZLanf3Bi8Vk=";
        };
        "x86_64-linux" = pkgs.fetchurl {
          url = "https://github.com/oven-sh/bun/releases/download/bun-v1.5.0/bun-linux-x64-baseline.zip";
          hash = "sha256-leV+7L4V1FcLA1O60Onu4zZWyKTlM67oZ3ga2+LacB0=";
        };
      };
      pkgsFor = forAllSystems (
        system:
        import nixpkgs {
          inherit system;
          overlays = [
            bun2nix.overlays.default
            (final: prev: {
              bun = prev.bun.overrideAttrs (old: {
                version = "1.5.0";
                src = (bunSources prev).${system};
                passthru = (old.passthru or { }) // {
                  sources = bunSources prev;
                };
              });
            })
          ];
        }
      );
    in
    {
      devShells = forAllSystems (system: {
        default =
          let
            pkgs = pkgsFor.${system};
          in
          pkgs.mkShell {
            packages = with pkgs; [
              bun
              postgresql_17
              caddy
              cloudflared
              git
              # Supply-chain and workflow gates, pinned by flake.lock so CI and
              # local runs use the same binaries without downloading at run time.
              gitleaks
              actionlint
              # The compose provider for `podman compose`. Podman itself comes
              # from the host; this makes the provider the same on every host.
              podman-compose
            ];
            shellHook = ''
              export PATH="${pkgs.bun}/bin:$PATH"
            '';
          };
      });

      apps = forAllSystems (
        system:
        let
          pkgs = pkgsFor.${system};
        in
        {
          # `nix run .#stg -- up` runs the staging wrapper without the shell.
          # The wrapper starts the stack through scripts/stack.sh, so it needs
          # bun (the runtime environment helper), psql (the Paddle connection
          # lookup) and curl (the check gate). podman and podman compose come
          # from the host: a container engine is host state, not a package.
          stg = {
            type = "app";
            program = "${pkgs.writeShellApplication {
              name = "stg";
              runtimeInputs = with pkgs; [
                bun
                postgresql_17
                coreutils
                curl
                gnugrep
              ];
              text = ''
                exec bash ${./scripts/stg.sh} "$@"
              '';
            }}/bin/stg";
          };
        }
      );

      packages = forAllSystems (
        system:
        let
          pkgs = pkgsFor.${system};
          bun = pkgs.bun;
          version = "0.1.0";
          src = lib.cleanSourceWith {
            src = ./.;
            filter =
              path: _type:
              let
                base = builtins.baseNameOf path;
              in
              !(builtins.elem base [
                ".git"
                "node_modules"
                "dist"
                "result"
              ])
              && !(lib.hasPrefix "result-" base)
              && !(lib.hasSuffix ".tsbuildinfo" base);
          };
          bunDeps = pkgs.bun2nix.fetchBunDeps { bunNix = ./bun.nix; };
          workspace = pkgs.stdenv.mkDerivation (finalAttrs: {
            pname = "hummingbird-workspace";
            inherit version;
            inherit src;
            inherit bunDeps;
            nativeBuildInputs = [ bun ];
            dontConfigure = true;
            buildPhase = ''
              runHook preBuild

              # Install from the bun2nix cache without touching the network.
              # Lifecycle scripts are skipped: the build needs no native
              # postinstall, and lefthook only installs git hooks for a
              # developer checkout.
              export HOME=$(mktemp -d)
              export BUN_INSTALL_CACHE_DIR=$(mktemp -d)
              cp -r ${bunDeps}/share/bun-cache/. "$BUN_INSTALL_CACHE_DIR"
              patchShebangs .
              bun install --frozen-lockfile --offline --ignore-scripts \
                --linker=isolated ${lib.optionalString pkgs.stdenv.hostPlatform.isDarwin "--backend=symlink"}
              bun run build

              runHook postBuild
            '';
            installPhase = ''
              runHook preInstall
              mkdir -p $out/lib/hummingbird
              cp -a apps packages node_modules package.json bun.lock \
                $out/lib/hummingbird/
              runHook postInstall
            '';
          });
          service =
            name: entrypoint:
            pkgs.writeShellScriptBin name ''
              cd ${workspace}/lib/hummingbird
              exec ${bun}/bin/bun ${entrypoint} "$@"
            '';
          creator-api = service "creator-api" "apps/creator-api/dist/index.js";
          creator-provision = service "creator-provision" "apps/creator-api/dist/provision-connection.js";
          usage-api = service "usage-api" "apps/usage-api/dist/index.js";
          buyer = service "buyer" "apps/buyer/dist/server/index.js";
          db-migrate = service "db-migrate" "packages/db/dist/migrate.js";
          expire-holds = service "expire-holds" "packages/db/dist/expire-holds.js";
          purge-run-events = service "purge-run-events" "packages/db/dist/purge-run-events.js";
          # The creator-side service is its own deployable: one image, started
          # only by deploy/creator-test/compose.yaml. It shares the repository
          # and the test gate, and is in no platform image or the default set.
          fake-creator = service "fake-creator" "apps/fake-creator/dist/index.js";
          dashboard = pkgs.runCommand "hummingbird-dashboard" { } ''
            mkdir -p $out
            cp -a ${workspace}/lib/hummingbird/apps/dashboard/dist/. $out/
          '';
          # Container images package the same service derivations the binary
          # outputs expose, so the image and the store path cannot drift.
          image =
            {
              name,
              contents,
              entrypoint ? null,
              cmd ? null,
              ports ? [ ],
              env ? [ ],
            }:
            pkgs.dockerTools.buildLayeredImage {
              name = "hummingbird-${name}";
              tag = version;
              contents = [ pkgs.cacert ] ++ contents;
              config = {
                Env = [
                  "PATH=/bin"
                  # Outbound TLS (creator endpoints, payment providers, SMTP).
                  "SSL_CERT_FILE=${pkgs.cacert}/etc/ssl/certs/ca-bundle.crt"
                  "NODE_EXTRA_CA_CERTS=${pkgs.cacert}/etc/ssl/certs/ca-bundle.crt"
                ] ++ env;
                ExposedPorts = builtins.listToAttrs (
                  map (port: {
                    name = "${toString port}/tcp";
                    value = { };
                  }) ports
                );
              }
              // lib.optionalAttrs (entrypoint != null) {
                Entrypoint = entrypoint;
              }
              // lib.optionalAttrs (cmd != null) { Cmd = cmd; };
            };
          creator-api-image = image {
            name = "creator-api";
            env = [
              "HB_VERSION=${version}"
              "HB_COMMIT=${builtins.getEnv "HB_BUILD_COMMIT"}"
            ];
            contents = [
              creator-api
              bun
            ];
            entrypoint = [ "/bin/creator-api" ];
            ports = [ 3000 ];
          };
          usage-api-image = image {
            name = "usage-api";
            env = [
              "HB_VERSION=${version}"
              "HB_COMMIT=${builtins.getEnv "HB_BUILD_COMMIT"}"
            ];
            contents = [
              usage-api
              bun
            ];
            entrypoint = [ "/bin/usage-api" ];
            ports = [ 3001 ];
          };
          buyer-image = image {
            name = "buyer";
            env = [
              "HB_VERSION=${version}"
              "HB_COMMIT=${builtins.getEnv "HB_BUILD_COMMIT"}"
            ];
            contents = [
              buyer
              bun
            ];
            entrypoint = [ "/bin/buyer" ];
            ports = [ 3002 ];
          };
          # The creator-side deployable. Deliberately absent from `default` and
          # from the platform compose file: deploy/creator-test starts it.
          fake-creator-image = image {
            name = "fake-creator";
            contents = [
              fake-creator
              bun
            ];
            entrypoint = [ "/bin/fake-creator" ];
            ports = [ 4100 ];
          };
          # One image holds the run-to-completion jobs; the deploy order picks
          # the binary with `command:`. No entrypoint, so an override is a
          # plain command rather than an argument to the first job.
          jobs-image = image {
            name = "jobs";
            contents = [
              db-migrate
              expire-holds
              purge-run-events
              bun
              pkgs.bash
              # The sweep loop in compose.yaml is `while :; do job; sleep 60;
              # done`. Without sleep in the image that command fails and the
              # loop spins flat out - one sweep every few milliseconds.
              pkgs.coreutils
            ];
            cmd = [ "/bin/db-migrate" ];
          };
          # Caddy plus the dashboard build: the edge in the documented topology.
          edge-root = pkgs.runCommand "hummingbird-edge-root" { } ''
            mkdir -p $out/srv/dashboard $out/etc/caddy $out/tmp
            cp -a ${dashboard}/. $out/srv/dashboard/
            cp ${./Caddyfile} $out/etc/caddy/Caddyfile
          '';
          edge-image = image {
            name = "edge";
            contents = [
              pkgs.caddy
              edge-root
            ];
            entrypoint = [
              "/bin/caddy"
              "run"
              "--config"
              "/etc/caddy/Caddyfile"
              "--adapter"
              "caddyfile"
            ];
            ports = [ 8080 ];
            env = [
              "HOME=/tmp"
              "XDG_DATA_HOME=/tmp/caddy/data"
              "XDG_CONFIG_HOME=/tmp/caddy/config"
            ];
          };
          default = pkgs.symlinkJoin {
            name = "hummingbird";
            paths = [
              creator-api
              creator-provision
              usage-api
              buyer
              db-migrate
              expire-holds
              purge-run-events
              dashboard
            ];
          };
        in
        {
          inherit
            creator-api
            creator-provision
            usage-api
            buyer
            db-migrate
            expire-holds
            purge-run-events
            dashboard
            fake-creator
            default
            creator-api-image
            usage-api-image
            buyer-image
            fake-creator-image
            jobs-image
            edge-image
            ;
        }
      );
    };
}
