# Phase 1.2 credential discovery

**PASS**: The existing native service was located and authenticated without printing its credential. PID 403393, executable `/app/shuwen/neurx/artifact/build/serving_native/neurx_serve`, parent PID 1, process owner `shuwen`; systemd cgroup `neurx-serve.service`; loopback port 18973.

The live process environment contained `NEURX_API_KEY`. The configured systemd environment file is `/etc/neurx/neurx.env`, root-owned, group `shuwen`, regular, mode `0640`; its configured credential matched the live process credential in a private in-memory comparison. It is group-readable, not owner-only. The old `/tmp/neurx_wise_e2e.env` is absent. The systemd fragment is `/etc/systemd/system/neurx-serve.service`.

Authenticated `/health`, `/ready`, `/v1/models`, and `/metrics` returned 200; the listed model `neurx-qwen3.6-35b-a3b` identified `owned_by=neurx`. A deliberately invalid bearer key returned 401. No key, key hash, or credential content is included here. No credential was rotated and no service restarted.

**PENDING**: review membership of the group permitted to read the environment file under the deployment's access policy; no permissions were modified by this mission.
