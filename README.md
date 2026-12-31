# IntelloByte Office: expenses and internship letters

Copy `.env.example` to `.env.local` and fill in your Supabase URL and publishable key. Run `npm install` once, then `npm run dev`, and open http://localhost:3005.

- **Roles and descriptions:** `lib/roles.ts` (or add your own inside the app; those are stored in Supabase)
- **Letter wording, positions and PDF:** `lib/letter.ts`
- **Letterhead artwork:** `public/letter/` (the PDF prints; the PNG is the on-screen preview, so replace both together)
- **Database tables and access rules:** `supabase/schema.sql` (letters), then `supabase/expenses.sql` and `supabase/expenses-2.sql` (expenses, splits and transfers), `supabase/accounts.sql` and `supabase/documents.sql` (vault) and `supabase/projects.sql`, then `supabase/projects-2.sql` (projects), then `supabase/expenses-3.sql` (project costs), then `supabase/bills.sql` (quotations, invoices and receipts), and last `supabase/renewals.sql` (domains, hosting, maintenance and subscriptions). Run each once in the Supabase SQL Editor.
- **Expenses:** `app/expenses.tsx`, `app/expense-form.tsx`, `app/between.tsx` (transfers and who owes whom), `lib/expenses.ts`, `lib/balance.ts`. Categories are in `lib/expenses.ts`.
- **Projects:** `app/projects.tsx`, `app/project-form.tsx`, `lib/projects.ts`. A project shows every login that has its name in the vault, plus the ones attached by hand.
- **Bills:** `app/bills.tsx`, `app/bill-form.tsx`, `app/receipt-form.tsx`, `app/bill-sheet.tsx`, `app/bill-settings.tsx`. Money, GST rules, suggested services and first wording are in `lib/bills.ts`; the PDF design is in `lib/bill-pdf.ts`. The database gives the numbers (QT/26-27/001) and never skips one.
- **Renewals:** `app/renewals.tsx`, `app/renewal-form.tsx`. Dates, totals and the calendar file are in `lib/renewals.ts`. `app/api/expiry` reads a domain's end date from its public registry (RDAP) and an SSL date from the website itself.
- **Vault (logins and documents):** `app/vault.tsx`, `app/accounts.tsx`, `app/account-form.tsx`, `app/documents.tsx`, `app/document-form.tsx`, `lib/vault.ts`. Everything, files included, is encrypted in the browser with the vault password; Supabase holds only sealed data. If both the vault password and the recovery code are lost, nothing in it can be recovered by anyone.
- **Reading screenshots:** `app/api/scan/route.ts` sends the picture to Google Gemini. It needs `GEMINI_API_KEY` in `.env.local` and in the host's environment variables (Vercel > Settings > Environment Variables).
- **Sharing from GPay or PhonePe:** `app/manifest.ts` and `public/sw.js`. Works on Android after the live https site is installed from Chrome. iPhones do not support it; add the screenshot with the file button there.
- **Lists and calendar:** `app/pickers.tsx`. Every dropdown and date box in the app uses these two.
- **Look and drawings:** colours are at the top of `app/globals.css`. The drawings are in `public/art/`; replace a file to change one.
- **Check everything:** `npm test`

To put it online, host it anywhere that runs Next.js with the two values in `.env.local`, then set that
address as the Site URL in Supabase under Authentication > URL Configuration.

To add a colleague: they create an account in Supabase under Authentication > Users, then run this in the SQL editor:

```sql
insert into staff select id from auth.users where email = 'colleague@example.com';
```
