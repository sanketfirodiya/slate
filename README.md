# Slate

A private, keyboard-first issue tracker for one person's projects. Each account
has one workspace with projects, issues, labels, a list and a status board.

Built with Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui and
Supabase, and hosted on Vercel.

## Run it locally

You need Node.js 22.13 or later and a Supabase project with the
[migration](#database-migrations) applied.

```bash
npm install
cp .env.example .env.local   # then fill in the two Supabase values
npm run dev                  # http://localhost:3000
```

Without the Supabase settings the app still builds and starts, but the account
pages show "Slate is not configured".

## Environment variables

| Name | Needed | Purpose |
| -- | -- | -- |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Yes | Supabase publishable key |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | No | Older public key, used only if the publishable key is not set |
| `NEXT_PUBLIC_SITE_URL` | No | Public address of the app, used for links in confirmation emails |

These values are fixed **when the app is built**. After changing one, build or
deploy again.

Slate never needs a Supabase secret key, `service_role` key or database
password. Do not commit `.env.local` or any other file with real values.

Used by tests and scripts only:

| Name | Purpose |
| -- | -- |
| `SLATE_TEST_USER_A_EMAIL`, `SLATE_TEST_USER_A_PASSWORD` | Test account for browser tests, screenshots and the isolation check |
| `SLATE_TEST_USER_B_EMAIL`, `SLATE_TEST_USER_B_PASSWORD` | Second test account for the isolation check |
| `E2E_BASE_URL` | Runs the browser tests against this address instead of a local build |
| `SCREENSHOT_DIR` | Where screenshots go (default `test-results/screenshots`) |

## Database migrations

The schema, row-level security and database functions are in
`supabase/migrations`. To apply them to a hosted project:

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push --dry-run   # lists what would be applied
npx supabase db push
```

- **Do not run `supabase config push`.** `supabase/config.toml` describes the
  local stack and would replace the hosted site URL and email settings.
- If a migration was applied another way, such as through the Supabase
  dashboard or MCP server, its recorded version can differ from the file name.
  Compare them with `npx supabase migration list` before the next `db push`.

## Supabase settings

Set these in the Supabase dashboard. They are not stored in this repository.

1. **Authentication > URL Configuration**
   - Site URL: `https://slate-rosy-seven.vercel.app`
   - Redirect URLs: `https://slate-rosy-seven.vercel.app/auth/confirm` and
     `http://localhost:3000/auth/confirm`. Add preview addresses if sign-up
     should work there.
2. **Authentication > Sign In / Providers > Email**: keep "Confirm email" on.
3. **Confirmation email**: Supabase's default template works. Its link only
   signs the user in when opened in the browser that signed up; elsewhere the
   address is confirmed and Slate asks them to sign in. To sign in from any
   browser, change the link in the "Confirm signup" template to:

   ```
   {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email
   ```

4. **Email delivery**: Supabase's built-in service is for testing. It only
   sends to members of the Supabase organization and has a low hourly limit.
   Configure custom SMTP before other people sign up.
5. **Test accounts**: create two users under **Authentication > Users** with
   "Auto Confirm User" on. Never insert into `auth.users` with SQL.

## Checks and tests

| Command | What it does |
| -- | -- |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript |
| `npm test` | Unit, component and database tests. Needs no network, Docker or Supabase |
| `npm run build` | Production build |
| `npm run check:bundle` | Searches everything the browser can download from the build for administrative credentials |
| `npm run test:e2e` | Browser tests and screenshots |
| `npm run verify:isolation` | Shows on the hosted project that one account cannot reach another's data |

The database tests run the real migration in an in-process Postgres. They do not
replace `verify:isolation`, which tests the hosted project.

### Browser tests

```bash
npx playwright install chromium-headless-shell   # once
npm run build                                    # with the Supabase settings present
npm run test:e2e
```

The tests start the production build on port 3100. To test a deployment instead:

```bash
E2E_BASE_URL=https://slate-rosy-seven.vercel.app npm run test:e2e
```

- **Skipped means not run.** Tests that need missing settings are skipped, and
  the command still succeeds. Check the number of skipped tests; the HTML report
  gives the reasons. One test is for a build without settings, so it is always
  skipped when they are present.
- **They write to the test account.** Projects and labels cannot be deleted in
  Slate, so every run leaves archived projects and a label. Use a test account,
  never your own.
- **Screenshots** show the test account's email address. Playwright empties
  `test-results` before each run; set `SCREENSHOT_DIR` to keep them.
- **No root access on Debian or Ubuntu?** If Chromium reports missing
  libraries, this unpacks them into a temporary directory:

  ```bash
  eval "$(scripts/setup-chromium.sh)"
  ```

### Isolation check

```bash
npm run verify:isolation -- isolation.json
```

It signs in both test users and sends requests directly to Supabase's data API:
user B and a signed-out visitor try to read user A's rows, and user B also tries
to create, change and delete them. It checks archived projects too. The report
lists every request and response, without keys, tokens or emails. Each run
leaves one archived project in each account.

Exit status: 0 passed, 1 failed, 2 not run because settings are missing.

### Check by hand

These are not automated against a hosted project:

- Sign-up, the confirmation email, and a valid, used and expired link
- A new account is empty, and "Add sample data" fills it
- A screen reader, Safari, Firefox and a real input method editor

## Deploy to Vercel

1. Apply the [migration](#database-migrations) and the
   [Supabase settings](#supabase-settings).
2. Import the repository in Vercel. The Next.js defaults are correct.
3. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
   for Production, and for Preview if wanted. Set `NEXT_PUBLIC_SITE_URL` to the
   production address for Production only.
4. Deploy. Redeploy after any change to these variables.
5. On the production address, sign in, create an issue, edit it, and refresh to
   confirm that it was saved.

## Keyboard shortcuts

| Key | Action |
| -- | -- |
| Cmd+K or Ctrl+K | Open the command palette |
| C | Create an issue |
| / | Search issues |
| J / K | Select the next or previous issue in the list |
| Enter | Open the selected issue |
| Esc | Close the top dialog or menu |
| ? | Show all shortcuts |

## Known limits

- All issues load at once. The list slows down noticeably from about 1,000
  issues.
- There is no password reset, no way to restore an archived project, and no
  prompt about unsaved text when using the browser's Back button or closing the
  tab.
- The letter shortcuts follow the typed character, so they do not work on
  non-Latin keyboard layouts.

## Where things are

| Path | Contents |
| -- | -- |
| `src/app` | Routes, and the design tokens in `globals.css` |
| `src/components/ui` | shadcn/ui components and their variants |
| `src/components/workspace` | The workspace: views, dialogs and shared state |
| `src/lib/domain` | Types, validation, search and filters |
| `src/lib/actions`, `src/lib/data` | Writes and loading |
| `src/lib/shortcuts` | The shortcut map and its listener |
| `supabase/migrations` | Schema and row-level security |
| `tests`, `e2e` | Jest and Playwright tests |
