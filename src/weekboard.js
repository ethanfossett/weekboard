import { openDatabase, schema } from './database.js';
import { openMoney } from './money.js';
import { nutrients, openMeals } from './meals.js';
import { openTraining, trainingTotals } from './training.js';
import { openNutritionGoals } from './nutrition-goals.js';
import { openBudgets } from './budgets.js';
import { openChecklist } from './checklist.js';
import { openRegister } from './register.js';
import { day, week } from './values.js';

export function openWeekboard(filename = ':memory:') {
  const db = openDatabase(filename);
  try {
    schema(db);
    const money = openMoney(db);
    const meals = openMeals(db);
    const training = openTraining(db);
    const budgets = openBudgets(db);
    const goals = openNutritionGoals(db);
    const checklist = openChecklist(db);
    const register = openRegister(db);
    return {
      money, meals, training, budgets, checklist, register, goals,
      close: () => db.close(),
      overview(selected) {
        const range = week(selected);
        const finance = money.overview(range.from, range.to);
        const mealCalendar = meals.calendar(range.from, range.to);
        const workouts = training.sessions(range.from, range.to);
        const checklistWeek = checklist.week(selected);
        const entries = new Map(range.days.map(day => [day, { day, bills: [], meals: [], workouts: [], tasks: checklistWeek.groups.get(day) }]));
        for (const bill of finance.due) entries.get(bill.due_day).bills.push(bill);
        for (const meal of mealCalendar) entries.get(meal.day).meals.push(meal);
        for (const session of workouts) entries.get(session.day).workouts.push(session);
        return { range, finance, days: [...entries.values()] };
      },
      onDate(selected) {
        const date = day(selected);
        return {
          date,
          finance: money.overview(date, date),
          meals: meals.calendar(date, date),
          workouts: training.sessions(date, date).map(session => ({
            session, totals: trainingTotals(training.sets(session.id)),
          })),
          tasks: checklist.week(date).groups.get(date),
        };
      },
      journal(selected) {
        const range = week(selected);
        const entries = meals.calendar(range.from, range.to);
        const dailyGoals = goals.byDay(range.days);
        const days = range.days.map(date => {
          const rows = entries.filter(entry => entry.day === date);
          const logged = rows.filter(entry => entry.eaten);
          const totals = Object.fromEntries(nutrients.map(key => [
            key, logged.reduce((sum, entry) => sum + entry.eaten.totals[key], 0),
          ]));
          return { date, rows, totals, goal: dailyGoals.get(date) };
        });
        return { range, days };
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
