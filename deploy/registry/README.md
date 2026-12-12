# The fleet's own registry

`deploy/registry/compose.yaml` runs the Docker Registry server that the platform
hosts pull from. It is a separate deployable, like `deploy/creator-test`: its own
compose file, its own project name (`hummingbird-registry`), its own port and its
own volume. The platform's `compose.yaml` never starts it and never depends on it
being on the same machine.

This exists so a fleet can be brought up without a hosted registry account. Each
push is one architecture, which is enough while the fleet is one architecture.
Swap `HB_IMAGE_REGISTRY` for `ghcr.io/<owner>/` later and nothing else changes:
the image references and the `pull` verb are the same.

## Start it

On the machine that will serve the images:

```bash
podman compose -f deploy/registry/compose.yaml up -d
curl -fsS http://127.0.0.1:5000/v2/          # {} once it is up
```

Storage is one named volume, `hummingbird-registry_registry-data`. Back it up or
do not: every layer in it is rebuildable from the flake and the tag.

## Mark it insecure on every host that uses it

The registry speaks plain HTTP on a private address. podman refuses an
unencrypted registry unless the host says so, per host, in
`/etc/containers/registries.conf`:

```toml
[[registry]]
location = "10.231.7.20:5000"
insecure = true
```

A host-local trial can use `127.0.0.1:5000`, which podman already treats as
insecure — nothing else needs to change on a machine that both builds and pulls.

This is a private-network decision, not a shortcut: TLS needs a name and a
certificate, and an internal registry reached only by the fleet's own hosts does
not gain anything from one. If the registry ever has to cross an untrusted
network, put TLS in front of it or use a hosted registry instead.

## Build, push, pull

```bash
# on the machine with the checkout
scripts/stack.sh build --env-file deploy/env/local.example.env
scripts/stack.sh push  --env-file deploy/env/local.example.env

# on a host that pulls
scripts/stack.sh pull  --env-file /etc/flea-market/prd.env
scripts/stack.sh up    --env-file /etc/flea-market/prd.env
```

`push` tags every image this checkout built, from `localhost/hummingbird-<name>`
to `<HB_IMAGE_REGISTRY>hummingbird-<name>`, and pushes it. It pushes a tag; it
never overwrites a digest, so a rollback is the previous tag.

## What it does not do

- **No manifest lists.** One push is one architecture. A mixed fleet needs
  either two registries or the hosted path in `.github/workflows/release.yml`.
- **No authentication.** Bind it to the fleet network and expose nothing else.
  Any host that can reach the port can push.
- **No retention policy.** Tags accumulate in the volume. Delete through the
  Registry API, which is enabled in the compose file:

  ```bash
  # the tags of one image
  curl -fsS http://10.231.7.20:5000/v2/hummingbird-jobs/tags/list
  # one tag: resolve its digest, then delete that digest
  curl -fsS -H 'Accept: application/vnd.docker.distribution.manifest.v2+json' \
    -I http://10.231.7.20:5000/v2/hummingbird-jobs/manifests/0.1.0
  curl -fsS -X DELETE \
    http://10.231.7.20:5000/v2/hummingbird-jobs/manifests/<digest>
  ```
