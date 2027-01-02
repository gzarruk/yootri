# Claude connector (trial)

Lets your own Claude apps reach yootri, with no API key and no bill. This first
version only uses a **test document** and a made-up season, never your training plan.

Run everything from this folder. Use Cloudflare's **Free** plan and do not add a card.

1. **Service account.** In the Google Cloud console, in the project yootri already uses
   (`projectId` in `index.html`; a new project has no data, and may have billing on):
   IAM & Admin → Service Accounts → Create. Give it the role **Cloud Datastore User**
   and nothing else. Then Keys → Add key → JSON. Keep the file outside this repo.
2. **Your user id.** Firebase console → Authentication → Users → copy your **User UID**.
3. **Deploy.**

   ```sh
   npx wrangler login
   npx wrangler deploy
   npx wrangler secret put OWNER_UID                        # paste the User UID
   npx wrangler secret put SERVICE_ACCOUNT < ~/path/to/key.json
   openssl rand -hex 32 | tee /dev/tty | npx wrangler secret put CONNECTOR_KEY
   ```

   The last line prints your secret key. Save it in your password manager.
   `deploy` prints an address ending in `workers.dev`.
4. **Claude on the web** (this also covers Desktop and mobile): Settings → Connectors →
   Add custom connector. The address is `https://….workers.dev/mcp`. For sign-in choose
   **API key**, sent as `Authorization: Bearer`.
5. **Claude Code:**

   ```sh
   claude mcp add --transport http yootri https://….workers.dev/mcp --header "Authorization: Bearer YOUR_KEY"
   ```

6. **Test** in Desktop, on your phone and in Claude Code: "Write a yootri test note
   saying hello from my phone, then read it back." Then, in any one of them: "Run the
   yootri full season test 20 times." That is the heaviest work the real version will do.
7. **Check the limits.** Cloudflare dashboard → Workers → yootri-connector → Metrics.
   Look for errors called *Exceeded CPU Limits*. None after the 20 season tests is a pass.
   Measured 2 Jan 2027: 4 to 8 ms typical, 16 ms once, on a server just started. The limit is
   10 ms, with some slack for rare overruns. A new service account can answer 403 for a few
   minutes before it settles.

To cut off access, set a new `CONNECTOR_KEY`. To remove it all: `npx wrangler delete`.
