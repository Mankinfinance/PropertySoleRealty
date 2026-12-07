# Sole Real Estate CRM (server edition)

The Sole CRM with a server behind it, so follow ups actually go out by SMS and email on their own.

- **Autopilot sending.** Every automation set to Autopilot (on the Automations page) sends by itself, every few minutes, inside sending hours (default 8am to 7pm Sydney time, Monday to Saturday).
- **Send now.** On items set to Review, open the item, check it, press Send now.
- **Replies come back.** Tenant and landlord SMS replies land in the CRM as a task ("Reply to Jake: ...") and in their history. Unknown numbers become a new lead.
- **Opt outs handled.** Marketing messages (lead nurture, birthdays, home anniversaries, keep in touch) get "Reply STOP to opt out" on SMS and an unsubscribe link on email, as the Spam Act 2003 requires. STOP replies and unsubscribe clicks are recorded on the contact and respected from then on. Tenancy messages (arrears, inspections, renewals) are not marketing and don't get the footer.
- **Safety rails.** Test mode (`DRY_RUN=true`) records everything and delivers nothing. Each person gets at most one automatic message a day. A failed send shows in red on the Today page and retries up to 3 times. Formal notices (termination, rent increase) stay as tasks for a person, never automatic.
- **Shared and live.** Everyone signs in with their own name and the team password; changes appear on everyone's screen straight away.
- **Claude (optional).** With an Anthropic API key, "Rewrite" on any message and the quick capture bar use Claude.

## What you need

| Thing | Suggested | Why |
|---|---|---|
| Hosting | Render (render.com), Starter plan with a 1 GB disk | Runs the server 24/7 and keeps the database file |
| SMS | ClickSend (Australian) with a dedicated virtual number, or Twilio | Sends texts; a dedicated number lets tenants reply |
| Email | Your existing Microsoft 365 or Google Workspace mailbox over SMTP, or Resend | Sends from your own address |
| Claude | An Anthropic API key (optional) | Rewrite and quick capture |

Any host that runs Docker or Node 22.13+ with a persistent disk works (Railway, Fly.io, a small VPS).

## 1. Try it on your computer

```bash
npm install
cp .env.example .env      # then set TEAM_PASSWORD and SESSION_SECRET in .env
npm run seed              # optional: loads the sample South West Sydney portfolio
npm start                 # open http://localhost:3000
npm test                  # runs the end to end checks in test mode
```

## 2. Put it online (Render)

1. Push this folder to a private GitHub repository.
2. In Render: **New > Blueprint**, pick the repository. It reads `render.yaml`.
3. Fill in the values it asks for: `TEAM_PASSWORD`, `PUBLIC_URL` (the address Render gives you, or your own domain), and the SMS and email settings below. `SESSION_SECRET` and `HOOK_SECRET` are generated for you.
4. It starts in **test mode** (`DRY_RUN=true`). Sign in, open **Automations > Sending**, and send yourself a test.
5. When you're happy, set `DRY_RUN` to `false` in Render's Environment tab. Sending is now live.

To use your own address (for example crm.solerealestate.com.au), add it under the service's Custom Domains in Render and update `PUBLIC_URL`.

## 3. SMS

**ClickSend**
1. Create an account, then go to **Developers > API Credentials** for your username and API key.
2. Buy a dedicated number (Numbers > Buy). Put it in `SMS_FROM` as +614xxxxxxxx. Without one, replies may not come back to you.
3. Set up replies: **Messaging > Inbound rules > SMS**, action **URL**, address `https://<your-crm>/hooks/sms/<HOOK_SECRET>` (copy `HOOK_SECRET` from Render).

**Twilio**
1. Set `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, and either `TWILIO_FROM` (an Australian number) or `TWILIO_MESSAGING_SERVICE_SID`.
2. On the number, set "A message comes in" to the webhook `https://<your-crm>/hooks/sms/<HOOK_SECRET>` (HTTP POST).

Australia has a sender ID register for businesses sending under a name rather than a number; check your provider's current guidance on registration before using an alphanumeric sender.

## 4. Email

**Microsoft 365:** `SMTP_HOST=smtp.office365.com`, `SMTP_PORT=587`, `SMTP_USER` and `EMAIL_FROM` set to the mailbox. SMTP AUTH must be turned on for that mailbox in the Microsoft 365 admin centre (Users > the mailbox > Mail > Manage email apps > Authenticated SMTP). If your tenant has security defaults that block it, use Resend instead.

**Google Workspace:** `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_PASS` is an app password for that account.

**Resend:** `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, and verify solerealestate.com.au in Resend so mail isn't marked as spam.

Replies to emails go to the sending mailbox (or `EMAIL_REPLY_TO`), as normal.

## 5. Move your data across from the Claude version

In the Claude-hosted CRM, open **Import** and press **Copy data for the server**. In the server CRM, open **Import > Moving from the Claude version?**, paste, and press **Import everything**. Contacts, properties, deals, tasks, jobs, history and settings all come across. New data from Eagle can be imported as CSV on the same page.

## 6. Turning automations on

On **Automations**, each rule has **Review** (you press Send) or **Autopilot** (sends by itself). A sensible start:

- Autopilot: Routine inspections, Smoke alarm checks, Work order follow up, Owner approval chase, Open home reminders, Rental applicant follow up, Birthday messages, Landlord lead nurture.
- Review for a few weeks first: Rent arrears ladder, Lease renewal run, Annual rent review, Tenant vacating.

## Maintenance that runs itself

1. On each property, open **Public links** and press **Create links**. Give the tenant the **repair link** (in the welcome email, on the fridge magnet, in your email signature).
2. The tenant picks the problem, adds photos and sends it. If it is on the NSW urgent repairs list, the office mobile gets a text straight away and, if you set a preferred tradie for that kind of job (**Automations > Maintenance**), the work order goes out by itself.
3. The tradie gets a text with their own work order link. From it they book a time (the tenant is told), send a quote, or mark the job done with photos and the invoice.
4. Quotes over the approval limit ($500 by default, or per property) go to the owner, who approves, declines or asks for a call on their phone. Approval sends the work order automatically.
5. The **Maintenance** page shows every job by stage. The automations chase tradies who haven't booked, owners who haven't answered, and jobs that were booked but not closed.

## Leasing

1. On the **Leasing** page, press **Create links** for a vacancy and add inspection times. Put the booking and apply links in your portal listings.
2. People who book are added as contacts and leads, get a reminder the day before, and get the apply link the day after.
3. Applications are scored out of 100 (affordability 40, employment 20, rental history 25, completeness 15). The current agent and the employer are emailed a one-minute reference form, and references not back in 2 days become a call task.
4. Tick the best applicants and press **Send to owner to choose**. The owner sees a summary of each (no ID documents) and approves one. The applicant is told straight away, and one button tells everyone else.

**Privacy.** Application documents (ID, payslips) are stored on the server disk, shown only to signed-in staff, and deleted automatically 90 days after the application is decided. Your privacy policy should say this. Anyone with a public link (repair, apply, book) can use it, so share each one only where it belongs; to cancel a link, press Create links again for a new one.

## Rent from Eagle or the bank

**Import > Rent paid to** keeps the arrears automation accurate.

- **Eagle:** export a report with the property address and the "paid to" date, then paste or drop it. Matches are by address.
- **Bank:** download the trust account transactions as CSV. Each credit is matched by the tenant's payment reference (put it on the property as **Bank reference**), then the tenant's surname, then (ticked off by default, for you to check) the exact rent amount. The paid to date moves forward by the days the payment covers.

You always see the matches before anything changes.

## NSW rules built in

7 days' notice for routine inspections and no more than 4 in 12 months, one rent increase in 12 months with 60 days' written notice, bonds lodged with Rental Bonds Online within 10 working days, 14 days for a non-payment termination notice, and the Fair Trading urgent repairs list (tenants may arrange urgent repairs themselves up to $1,000 if they can't reach you). These were current when this was written; check NSW Fair Trading for changes from time to time, and update the templates on **Automations** if the rules move.

## Backups

Everything lives in `sole.db` plus the `uploads` folder (photos and documents), in `DATA_DIR` (`/var/data` on Render). Render keeps daily disk snapshots; for your own copy, download the file from the Render shell now and then.

## How it fits together

```
public/engine.js     the automation rules, shared by the browser and the server
public/index.html    the CRM screen
src/server.js        sign in, data API, live updates, SMS reply webhook, unsubscribe page
src/sender.js        sends a message, runs the autopilot on a timer
src/ops.js           repair requests, work orders, owner approvals, open homes, applications, references
src/files.js         photo and document uploads
src/providers.js     ClickSend, Twilio, SMTP and Resend
src/ai.js            Claude rewrite and quick capture
src/db.js            SQLite storage
scripts/test.js      end to end checks (npm test)
```
