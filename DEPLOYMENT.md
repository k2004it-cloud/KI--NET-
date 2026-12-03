# Vercel deployment

The project is a Vite single-page app. Vercel builds it with `npm run build` and serves the `dist` folder. `vercel.json` sends direct route requests such as `/admin` and `/superadmin` back to `index.html`.

## Preview deployment

Start with a Preview deployment for visual review. To keep Preview isolated from the live Supabase project, leave the Supabase URL and publishable key unset in Vercel's **Preview** environment. The customer page uses local sample data in this mode; staff sign-in and backend writes will be unavailable until Preview is connected to a separate staging Supabase project.

If a staging Supabase project is configured later, add these Preview variables using its values:

```text
VITE_SUPABASE_URL
VITE_SUPABASE_PUBLISHABLE_KEY
VITE_SUPABASE_ENVIRONMENT=staging
```

## Production deployment

Add the following variables in Vercel's **Production** environment using the existing production Supabase project:

```text
VITE_SUPABASE_URL
VITE_SUPABASE_PUBLISHABLE_KEY
VITE_SUPABASE_ENVIRONMENT=production
```

The Supabase publishable key is intended for browser use. Never add a Supabase service-role key, Daraja consumer secret, or Daraja passkey to a `VITE_` variable. Daraja credentials belong in Supabase Edge Function secrets when the payment functions are implemented.

Environment-variable changes apply to new deployments, so redeploy after saving them.

## M-Pesa sandbox checkout

The `mpesa-stk-push` Edge Function reads `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_PASSKEY`, and `MPESA_ENVIRONMENT` from Supabase Edge Function secrets. Keep `MPESA_ENVIRONMENT=sandbox` while testing. This function is intentionally restricted to Safaricom's sandbox host.

From the project folder, apply the transaction callback-token migration and deploy the function:

```powershell
npx supabase@latest db push --remote
npx supabase@latest functions deploy mpesa-stk-push --no-verify-jwt --remote
```

If PowerShell says `supabase` is not recognized, use the `npx` commands above. They may prompt to download the CLI; approve the CLI package install, then review the displayed Supabase project and migration summary before confirming the hosted database change.

JWT verification is disabled for this guest-checkout endpoint so it can receive both browser requests and Safaricom callbacks. The function validates the package against the database, limits attempts by caller IP and phone, and requires a per-transaction callback token. Do not deploy a modified version with production credentials or a production Safaricom host without a separate security review.

The customer page invokes the Edge Function and polls its transaction status. A confirmed payment is recorded in the billing database. Automatic Wi-Fi access activation still requires the router/network integration.

## Link and deploy after creating the Vercel account

From this project folder, sign in through the Vercel CLI and link the folder to a Vercel project:

```powershell
npx vercel login
npx vercel link
```

Create a Preview deployment with:

```powershell
npx vercel
```

Create a Production deployment only after Production environment variables are configured and the app is ready for public use:

```powershell
npx vercel --prod
```

Keep `.env` local. It is excluded by `.gitignore`; add environment values through Vercel Project Settings instead.
