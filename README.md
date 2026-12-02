# Weekboard

Weekboard is a local personal planner. It brings your bills, spending, meals, workouts, and checklist into a single calendar. Use **This week** to see what is coming up and open any date for the day's details.

## Start with the demo

Use Node.js 22.21 or newer. Open a terminal in the Weekboard folder containing `package.json` and run:

```sh
npm start -- --demo
```

Open [Weekboard in your browser](http://127.0.0.1:3000). The demo opens to **Wednesday, May 15, 2030** with fictional records. Stop it with Ctrl+C and start it again whenever you want to reset your changes. Weekboard runs offline using Node's built-in HTTP server and SQLite.

## Get to know the app

### 1. Open a week and drill into a day

1. On **This week**, click **Wed, May 15** in the calendar.
2. Find **Sample transit** under spending, **Berry oat bowl** and **Tofu and vegetables** under meals, and **Full body B** under training.
3. Click **Next day** to see Thursday's plans or **Back to week** to return to the calendar. Use **Jump to date** to open a specific week. Weeks start on Monday.

### 2. See where money went

1. Open **Money → Monthly budgets**. For May 2030, **Groceries** starts at **$65.30 spent** against a **$160.00** limit.
2. Click **Money** in the top navigation, choose **Log expense**, and enter a name like **Demo market snack**. Select **Groceries**, enter **12.34**, keep the date at **May 15, 2030**, and save.
3. In **Money → Browse transactions**, search for **Demo market snack**. The result should show **$12.34**. Reopen **Monthly budgets** and look for **$77.64 spent** and **$82.36 remaining** in Groceries.
4. To try bill payments, click **Money** in the top navigation and open **Sample water bill**. Its occurrence was due **May 14**. Choose **Mark occurrence paid** to record **$28.50** as paid on **May 15**, then confirm the occurrence is marked paid. You can reopen the payment from **Payment history** to correct its amount, payment date, or notes.

**Money rules.** A bill is a scheduled amount. A payment is what you actually entered as paid, and an expense is a separate manual entry. Monthly spending uses the payment or expense date. When a recurring due date does not exist in a shorter month, the bill falls on that month’s last day. Amounts use USD.

### 3. Turn a meal plan into a food log

1. Open **Meals** and select the planned **Tofu and vegetables** on **May 15**. The plan displays **405 kcal**.
2. Choose **Log the planned meal**. The dish now appears under **Logged**. Back in the **Meal calendar**, May 15 should show **795 kcal** logged, up from **390 kcal**.
3. Open the entry again to find **Correct this log** and **Undo log**. Undoing this entry restores it to the plan and brings the day's logged total back to **390 kcal**.

**Food library** holds nutrition per serving. **Saved meals** combine foods and quantities you can reuse. **Nutrition targets** lets you enter your own daily amounts with a start date. The journal totals come from food you've logged. Existing plans and logs retain the serving values they originally recorded unless you explicitly correct them.

### 4. Complete a workout

1. Open **Training**, choose **Full body B** on **May 15**, and select **Start workout**.
2. Under **Log a set**, choose **Step-up**, enter **8 reps** and **0 kg**, then click **Add set**. **Actual sets** should show **1 set · 8 reps**.
3. Choose **Complete workout** under **Workout actions**. The training calendar and weekly dashboard should now show that workout as **Completed**. If you entered a set incorrectly, use **Reopen to edit sets** on the workout.

**Exercise library** holds individual movements. **Workout plans** store target sets, reps, and load. A scheduled workout captures those targets and stores actual sets separately. Use **Start without a plan** to record an unscheduled workout.

### 5. Check something off

Open **Checklist**, select **Refill the workout water bottle**, and choose **Mark done**. Return to **This week** and look for the **Done** label. Choose **Reopen item** on the detail page to put it back on your list.

## Use an empty planner

Run `npm start` to open your regular planner. It starts empty on the first launch and keeps changes in `data/weekboard.sqlite`. The app listens only on your machine. To record your first bill or expense, start by adding a category under **Money → Manage categories**. If port 3000 is busy, use `PORT=3001 npm start -- --demo` on Linux or macOS and open port 3001 instead.

To make a copy of a regular planner, supply a new filename in an existing directory:

```sh
npm run backup -- data/weekboard-copy.sqlite
```

Open that copy with `WEEKBOARD_DB=data/weekboard-copy.sqlite npm start`. Keep any database containing personal records private.

## Tests and project layout

Run `npm test` from the Weekboard folder. The test suite covers weekly and monthly totals, meal and workout logging, browser-facing requests, and saving and reopening data.

- `src/database.js` defines the SQLite tables and handles transactions.
- The money, meal, training, and checklist modules in `src/` implement each feature's rules. `src/weekboard.js` puts the week and day views together.
- `src/server.js`, `src/routes.js`, the view modules, and `assets/app.css` handle the browser interface.
- `test/` contains the tests. `test-support/` provides fictional fixtures and helpers.

MIT licensed. See [LICENSE](LICENSE).
