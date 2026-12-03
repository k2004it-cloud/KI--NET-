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
