{
  description = "V1 digital product distribution and entitlement platform";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";

  outputs =
    { self, nixpkgs }:
    let
      lib = nixpkgs.lib;
      # Two Linux systems because a container image is a Linux artifact: an arm
      # laptop runs arm64 and the cloud runs amd64. aarch64-darwin stays for the
      # dev shell and the binary outputs. `scripts/stack.sh build` picks the
      # system from HB_IMAGE_PLATFORM and builds it in a Linux container.
      systems = [ "aarch64-darwin" "aarch64-linux" "x86_64-linux" ];
      forAllSystems = lib.genAttrs systems;
      pkgsFor = forAllSystems (system: import nixpkgs { inherit system; });
    in
    {
      devShells = forAllSystems (system: {
        default =
          let
            pkgs = pkgsFor.${system};
          in
          pkgs.mkShell {
            packages = with pkgs; [
              nodejs_24
              pnpm_11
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
              export PATH="${pkgs.nodejs_24}/bin:${pkgs.pnpm_11}/bin:$PATH"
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
          # node (the runtime environment helper), psql (the Paddle connection
          # lookup) and curl (the check gate). podman and podman compose come
          # from the host: a container engine is host state, not a package.
          stg = {
            type = "app";
            program = "${pkgs.writeShellApplication {
              name = "stg";
              runtimeInputs = with pkgs; [
                nodejs_24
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
          nodejs = pkgs.nodejs_24;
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
          workspace = pkgs.stdenv.mkDerivation (finalAttrs: {
            pname = "hummingbird-workspace";
            inherit version;
            inherit src;
            pnpmDeps = pkgs.fetchPnpmDeps {
              inherit (finalAttrs) pname version src;
              fetcherVersion = 3;
              hash = "sha256-y06OEHLJ7Md4AYs0NbuN8Swb+1JRifROiyDRqnhaRxQ=";
              # The fetch runs in a builder, often in a container network, with
              # a default of 16 parallel connections. A network that drops a few
              # turns that into a failed build, so fetch with fewer connections
              # and retry more. The store it produces is unchanged.
              prePnpmInstall = ''
                pnpm config set network-concurrency 4
                pnpm config set fetch-retries 5
              '';
            };
            nativeBuildInputs = [
              nodejs
              pkgs.pnpm_11
              pkgs.pnpmConfigHook
            ];
            buildPhase = ''
              runHook preBuild
              pnpm -r --if-present build
              runHook postBuild
            '';
            installPhase = ''
              runHook preInstall
              mkdir -p $out/lib/hummingbird
              cp -a apps packages node_modules package.json pnpm-workspace.yaml \
                $out/lib/hummingbird/
              runHook postInstall
            '';
          });
          service =
            name: entrypoint:
            pkgs.writeShellScriptBin name ''
              cd ${workspace}/lib/hummingbird
              exec ${nodejs}/bin/node ${entrypoint} "$@"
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
              nodejs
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
              nodejs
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
              nodejs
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
              nodejs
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
