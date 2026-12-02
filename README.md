# Weekboard

Weekboard is a local-first personal planner for the things that tend to land in different places. Review bills, expenses, meals, workouts, and checklist items in one weekly view, then open a day to see the details.

## Get started

Use Node.js 22.21 or newer with npm. Weekboard uses Node's built-in HTTP server, SQLite, and test runner. There are no external packages or services to install.

```sh
npm test
npm start -- --demo
```

Open http://127.0.0.1:3000. The demo opens to Wednesday, May 15, 2030, so the same walkthrough works every time. Its fictional records and your demo edits are isolated in a temporary database. Stop the demo with Ctrl+C. Restarting it creates a fresh copy.

For an empty planner that keeps your changes, run `npm start`. The SQLite file lives at `data/weekboard.sqlite`. Set `PORT` to use a different port or `WEEKBOARD_DB` to select another local database file. The app listens on the loopback interface and is designed for one person on their own machine.

## What you can do

| Area | Workflow |
| --- | --- |
| Week and day | Move between weeks, jump to a date, or open a day to see what was due, spent, planned, or logged. |
| Bills and spending | Set up categories, enter bills and manual expenses, record or correct a payment, and filter the transaction register by date, category, type, or text. |
| Monthly budgets | Set spending limits by category and compare them with payments and expenses recorded in the same month. |
| Meals | Save foods and meals with serving sizes, schedule a meal, log what you ate, correct entries, and set your own daily nutrition targets by start date. |
| Training | Build plans from an exercise library or start a workout without a plan. Record sets, reps, and load, and revisit a completed workout to correct its sets. |
| Checklist | Schedule items by day and area, mark them done, or reopen them when plans change. |

Money amounts are in USD. Workout loads are in kilograms. Dates in regular use default to the machine's local date, and weeks start on Monday. Bill schedules that fall on the 29th, 30th, or 31st use the last day in a shorter month. Spending totals use the recorded payment date. Scheduled meals and workouts retain the template values captured when they were added.

## Try the demo

1. On **This week**, select **Wed, May 15**. The day details include Sample transit, Berry oat bowl, and Full body B.
2. Under **Money → Monthly budgets**, the initial May category limits total $1,160. Log a $12.34 Groceries expense dated May 15. Find that expense in **Browse transactions** and check that Groceries spending increased by $12.34.
3. Under **Meals**, open the planned **Tofu and vegetables** entry for May 15 and choose **Log the planned meal**. The entry should show the dish under **Logged** and the day's logged calories should increase by 405.
4. Under **Training**, open **Full body B** for May 15. Start the workout, log one set of eight step-ups, then complete the workout. Go back to **This week** and confirm it shows as completed.
5. Under **Checklist**, open **Refill the workout water bottle** and mark it done. You can reopen it from the same page.

## Back up a local database

Use a new destination file in an existing directory:

```sh
npm run backup -- data/weekboard-copy.sqlite
```

For a different source, pass it after the destination. To open the copy, run `WEEKBOARD_DB=data/weekboard-copy.sqlite npm start`. Keep any copies containing your own data private.

## Project layout

- `src/database.js` defines the SQLite schema and transaction utilities.
- `src/money.js`, `src/budgets.js`, `src/register.js`, `src/meals.js`, `src/nutrition-goals.js`, `src/training.js`, and `src/checklist.js` contain the data and domain rules.
- `src/weekboard.js` exposes the planner's data and assembles day and week views.
- `src/routes.js`, the view modules, and `assets/app.css` render and handle the browser workflows.
- `test/` covers the data model, SQLite persistence, and HTTP workflows.

MIT licensed. See [LICENSE](LICENSE).
