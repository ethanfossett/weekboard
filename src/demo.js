import { shiftDay } from './values.js';

export const demoToday = '2030-05-15';

function financeDemo(app, date) {
  const home = app.money.saveCategory({ name: 'Home' });
  const internet = app.money.saveCategory({ name: 'Utilities' });
  const food = app.money.saveCategory({ name: 'Groceries' });
  const travel = app.money.saveCategory({ name: 'Transport' });
  const rent = app.money.saveBill({ name: 'Sample apartment rent', category: home, amount: '820.00',
    firstDue: '2030-05-01', cadence: 'monthly', notes: 'Fictional recurring bill.' });
  app.money.pay(rent, { version: 1, due: '2030-05-01', paid: '2030-05-01' });
  app.money.saveBill({ name: 'Demo internet', category: internet, amount: '52.00',
    firstDue: '2030-05-17', cadence: 'monthly' });
  app.money.saveBill({ name: 'Sample water bill', category: internet, amount: '28.50',
    firstDue: '2030-05-14', cadence: 'monthly' });
  app.money.saveBill({ name: 'Demo transit pass', category: travel, amount: '16.00',
    firstDue: '2030-04-28', cadence: 'weekly' });
  app.money.saveBill({ name: 'Fictional move-in fee', category: home, amount: '95.00',
    firstDue: '2030-05-19', cadence: 'once' });
  for (const [offset, category, amount, label] of [
    [-8, travel, '8.00', 'Sample bus tickets'],
    [-6, food, '24.75', 'Demo market trip'],
    [-3, home, '12.50', 'Sample shelf hardware'],
    [-2, food, '31.20', 'Demo groceries'],
    [0, travel, '5.00', 'Sample transit'],
    [-1, food, '9.35', 'Demo produce'],
  ]) {
    app.money.saveExpense({ day: shiftDay(date, offset), category, amount, label });
  }
  const month = date.slice(0, 7);
  for (const [category, amount] of [[home, '900.00'], [food, '160.00'], [internet, '100.00']]) {
    app.budgets.save({ month, category, amount });
  }
}

function mealDemo(app, date) {
  const foods = new Map();
  for (const [name, serving, calories, protein, carbs, fat] of [
    ['Rolled oats', 'Half cup dry', 150, 5, 27, 3],
    ['Plain yogurt', 'Small cup', 100, 9, 10, 3],
    ['Blueberries', 'Half cup', 45, 0.5, 11, 0.2],
    ['Chickpeas', 'Half cup', 135, 7, 22, 2],
    ['Cooked rice', 'Half cup', 105, 2, 23, 0.2],
    ['Roasted vegetables', 'One cup', 90, 2, 16, 3],
    ['Tofu', 'One portion', 120, 13, 3, 7],
    ['Apple', 'One medium fruit', 95, 0.5, 25, 0.3],
  ]) {
    foods.set(name, app.meals.saveFood({ name, serving, calories, protein, carbs, fat }));
  }
  const catalog = [
    ['Berry oat bowl', [['Rolled oats', 1], ['Plain yogurt', 1], ['Blueberries', 1]]],
    ['Chickpea rice bowl', [['Chickpeas', 1], ['Cooked rice', 1.5], ['Roasted vegetables', 1]]],
    ['Tofu and vegetables', [['Tofu', 1], ['Roasted vegetables', 2], ['Cooked rice', 1]]],
  ];
  const meals = catalog.map(([name, items]) => {
    const id = app.meals.saveMeal({ name });
    for (const [key, quantity] of items) {
      app.meals.changeMeal(id, { action: 'add', food: foods.get(key), quantity, version: app.meals.getMeal(id).version });
    }
    return id;
  });
  for (const [offset, slot, index, action] of [
    [-8, 'dinner', 2, 'log'], [-6, 'lunch', 1, 'log'], [-3, 'breakfast', 0, 'log'],
    [-2, 'breakfast', 0, 'log'], [-2, 'lunch', 1, 'plan'], [-1, 'dinner', 2, 'plan'],
    [0, 'breakfast', 0, 'log'], [0, 'dinner', 2, 'plan'], [1, 'lunch', 1, 'plan'],
    [2, 'breakfast', 0, 'plan'], [5, 'lunch', 2, 'plan'],
  ]) {
    app.meals.addEntry({ day: shiftDay(date, offset), slot, meal: meals[index], source: 'meal', action });
  }
  app.meals.addEntry({ day: date, slot: 'snack', source: 'food', food: foods.get('Apple'), quantity: 1, action: 'log' });
}

function trainingDemo(app, date) {
  const exercises = new Map();
  for (const [name, equipment] of [
    ['Goblet squat', 'Dumbbell'], ['Dumbbell row', 'Dumbbell'], ['Floor press', 'Dumbbells'],
    ['Step-up', 'Bench'], ['Band pull', 'Resistance band'], ['Plank', 'Exercise mat'],
  ]) {
    exercises.set(name, app.training.saveExercise({ name, equipment }));
  }
  const plans = [
    ['Full body A', [['Goblet squat', 3, 8, 12], ['Dumbbell row', 3, 10, 10], ['Floor press', 2, 8, 10]]],
    ['Full body B', [['Step-up', 2, 8, 0], ['Band pull', 3, 12, 0], ['Plank', 2, 1, 0]]],
  ];
  const routines = plans.map(([name, items]) => {
    const id = app.training.saveRoutine({ name });
    for (const [key, sets, reps, load] of items) {
      app.training.changeRoutine(id, { action: 'add', exercise: exercises.get(key), sets, reps, load,
        version: app.training.routine(id).version });
    }
    return id;
  });
  for (const [offset, plan, status] of [
    [-8, 0, 'completed'], [-6, 1, 'completed'], [-2, 0, 'skipped'],
    [0, 1, 'planned'], [2, 0, 'planned'], [6, 0, 'planned'],
  ]) {
    const id = app.training.schedule({ day: shiftDay(date, offset), routine: routines[plan] });
    const update = action => app.training.changeSession(id, { action, version: app.training.session(id).version });
    if (status === 'skipped') update('skip');
    if (status === 'completed') {
      update('start');
      for (const [key, , reps, load] of plans[plan][1]) {
        app.training.addSet(id, { exercise: exercises.get(key), reps, load,
          version: app.training.session(id).version });
      }
      update('finish');
    }
  }
}

export function seedDemo(app, date = demoToday) {
  financeDemo(app, date);
  mealDemo(app, date);
  trainingDemo(app, date);
  for (const [offset, title, area, completed] of [
    [-2, 'Review the sample bills', 'money', true],
    [0, 'Refill the workout water bottle', 'training', false],
    [1, 'Pick meals for the weekend', 'meals', false],
    [3, 'Put away the spare towels', 'home', false],
  ]) {
    const id = app.checklist.save({ day: shiftDay(date, offset), title, area });
    if (completed) app.checklist.change(id, { version: 1, action: 'complete' }, shiftDay(date, offset));
  }
}
