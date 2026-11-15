{
  description = "V1 digital product distribution and entitlement platform";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";

  outputs =
    { self, nixpkgs }:
    let
      lib = nixpkgs.lib;
      systems = [ "aarch64-darwin" "x86_64-linux" ];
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
              git
            ];
            shellHook = ''
              export PATH="${pkgs.nodejs_24}/bin:${pkgs.pnpm_11}/bin:$PATH"
            '';
          };
      });

      packages = forAllSystems (
        system:
        let
          pkgs = pkgsFor.${system};
          nodejs = pkgs.nodejs_24;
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
            pname = "flea-market-workspace";
            version = "0.1.0";
            inherit src;
            pnpmDeps = pkgs.fetchPnpmDeps {
              inherit (finalAttrs) pname version src;
              fetcherVersion = 3;
              hash = "sha256-MVvTK1TYe/8fq4i/unMmJw5PxmnGK+xh+FW4UT8c/jM=";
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
              mkdir -p $out/lib/flea-market
              cp -a apps packages node_modules package.json pnpm-workspace.yaml \
                $out/lib/flea-market/
              runHook postInstall
            '';
          });
          service =
            name: entrypoint:
            pkgs.writeShellScriptBin name ''
              cd ${workspace}/lib/flea-market
              exec ${nodejs}/bin/node ${entrypoint} "$@"
            '';
          creator-api = service "creator-api" "apps/creator-api/dist/index.js";
          creator-provision = service "creator-provision" "apps/creator-api/dist/provision-connection.js";
          usage-api = service "usage-api" "apps/usage-api/dist/index.js";
          db-migrate = service "db-migrate" "packages/db/dist/migrate.js";
          expire-holds = service "expire-holds" "packages/db/dist/expire-holds.js";
          dashboard = pkgs.runCommand "flea-market-dashboard" { } ''
            mkdir -p $out
            cp -a ${workspace}/lib/flea-market/apps/dashboard/dist/. $out/
          '';
          default = pkgs.symlinkJoin {
            name = "flea-market";
            paths = [
              creator-api
              creator-provision
              usage-api
              db-migrate
              expire-holds
              dashboard
            ];
          };
        in
        {
          inherit
            creator-api
            creator-provision
            usage-api
            db-migrate
            expire-holds
            dashboard
            default
            ;
        }
      );
    };
}
