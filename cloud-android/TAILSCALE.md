# Permanent bridge URL with Tailscale Funnel

By default each Actions run publishes a **random** `https://<random>.trycloudflare.com`
URL that dies with the run. Adding a Tailscale auth key makes the bridge URL
**permanent**:

```
https://<TS_HOSTNAME>.<your-tailnet>.ts.net/?token=<BRIDGE_TOKEN>
```

Same hostname on every run, real HTTPS certificate, so the browser can open
`wss://` from the HTTPS Vercel page. (A raw `http://100.x.y.z:7860` tailnet IP
will **not** work from that page — the browser blocks it as mixed content.)

## Why the old URL disappeared

`droidpocket-1.tail0a3027.ts.net` is what a **Codespace** produced, and the `-1`
suffix means the name `droidpocket` was already taken, so Tailscale renamed the
new node. Codespaces are disposable: when the codespace stopped, `tailscaled`'s
state (`/var/lib/tailscale`) went with it, an ephemeral node leaves the tailnet,
and Tailscale **deletes** it — so the DNS name and the Funnel route vanish
rather than returning an error.

Tailscale in a GitHub Actions job has the same lifecycle, but the workflow
re-claims the name on every run, so the URL is stable even though the machine is
not.

## Setup (one time, ~2 minutes, no credit card)

1. **Tailnet settings** — in the [Tailscale admin console](https://login.tailscale.com/admin/dns)
   enable **MagicDNS**, **HTTPS certificates**, and on the Funnel page enable
   **Funnel**. (You already had these on, since `droidpocket-1` served a Funnel URL.)
2. **Delete stale nodes** — in **Machines**, remove `droidpocket-1` (and any old
   `droidpocket`) so the name is free. An expired node keeps its name reserved
   and forces the next run to register as `droidpocket-2`.
3. **Create an auth key** — [Settings → Keys](https://login.tailscale.com/admin/settings/keys)
   → **Generate auth key**. Turn on **Reusable** and **Ephemeral**. Ephemeral
   matters: the node is deleted when the job ends, which frees `droidpocket` for
   the next run. A non-ephemeral key would produce `droidpocket-1`, `-2`, `-3`…
4. **Add the secret** — repository **Settings → Secrets and variables → Actions
   → New repository secret**, name `TAILSCALE_AUTHKEY` (the workflow also
   accepts `TS_AUTHKEY`). Optional: a repository **variable** `TS_HOSTNAME` if
   you want a name other than `droidpocket`.

Next start publishes `https://<TS_HOSTNAME>.<tailnet>.ts.net/?token=…` through
the same encrypted `droidpocket-tunnel` artifact, so the Vercel app needs no
change and shows the permanent URL in its Cloud tab.

## Notes

- If the job logs `Node registered as 'droidpocket-1' instead of 'droidpocket'`,
  a stale node still owns the name — delete it, and check the key is ephemeral.
- If Funnel fails, the workflow warns and **falls back to cloudflared**
  (`--protocol http2 --edge-ip-version 4`, then a `localhost.run` SSH tunnel),
  so a broken tailnet never blocks a start.
- Funnel only serves while the job is running. With the default 30-minute warm
  standby, the URL keeps working for that window and reconnecting after
  closing the tab stays under a second.
