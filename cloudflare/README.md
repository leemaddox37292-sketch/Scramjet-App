# Pacific Arcade edge Worker

This is an isolated Cloudflare Workers migration for the music charts, TMDB metadata and a fixed-origin static asset relay. It does not implement Scramjet, Wisp, arbitrary URL forwarding, browser rewriting, or the third-party gaming catalog routes. The existing Render branch is not changed.

## Cloudflare Git integration
- Repository: leemaddox37292-sketch/Scramjet-App
- Production branch: cloudflare-edge
- Root directory: cloudflare
- Worker name: pacific-arcade-edge
- Build command: leave blank
- Deploy command: npx wrangler deploy
- Use the Workers Free plan. Do not add billing details or paid products.

Deploy and visit the workers.dev URL + /health. It should respond with {"ok":true,...}. Try /api/top-songs to verify the upstream. In Worker settings > Variables and Secrets, add TMDB_READ_TOKEN or TMDB_API_KEY as a secret only if you already have an authorized TMDB account. Never commit a secret.

The only frontend allowed by CORS is https://d23v15zp7t1vqk.cloudfront.net. The asset relay is restricted to image and font files on that same origin (GET/HEAD only, no redirects). Use /assets/path/to/image.png for a known owned image. It is not a general browsing proxy.

After verifying the Worker in production, change the frontend's API base only for the four compatible API routes. Do not point Scramjet's WebSocket URL or unsupported catalog routes at this Worker. Keep the Render service online until the frontend is tested.

No charges are intentionally configured. Respect Cloudflare's Free plan limits and acceptable use policy.
