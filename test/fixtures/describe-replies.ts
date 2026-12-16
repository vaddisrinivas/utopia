// L42: what a model replies to five one-sentence app descriptions (fixture replies: no model call in tests).
export const SAMPLES: { say: string; reply: string }[] = [
  { say: "a tuition class fee tracker with who has paid",
    reply: `name: Class fees
icon: school
color: "#3949ab"
tip: One row per student per month. Tap Mark paid when the fee arrives.
lists:
  fees:
    title: student
    noun: Fee
    fields:
      student: text
      batch: [Class 8, Class 9, Class 10]
      amount: money
      due: date
      paid: check
    views: [table, board, calendar]
    seed:
      - { student: Aarav, batch: Class 9, amount: 1500, due: "2026-12-05", paid: true }
      - { student: Diya, batch: Class 10, amount: 2000, due: "2026-12-05", paid: false }
actions:
  mark_paid: { label: Mark paid, list: fees, set: { paid: true } }
` },
  { say: "a habit streak tracker",
    reply: "```yaml\nname: Streaks\nicon: fire\ncolor: \"#e65100\"\nlists:\n  habits:\n    fields:\n      name: text\n      streak: number\n      done: check\n    seed:\n      - { name: Drink water, streak: 4, done: false }\n      - { name: Read 20 pages, streak: 9, done: true }\nactions:\n  tick: { label: Done today, list: habits, set: { done: true } }\n```\n" },
  { say: "a kirana shop udhaar ledger",
    reply: `name: Udhaar book
icon: store
color: "#ef6c00"
stats:
  - { label: Udhaar due, sum: customers.balance }
  - { label: Late, count: customers, where: { status: Late } }
lists:
  customers:
    title: name
    noun: Customer
    fields:
      name: text
      phone: phone
      balance: money
      status: [Regular, Late, Settled]
    views: [table, board]
    seed:
      - { name: Sharma ji, phone: "9810000001", balance: 2450, status: Regular }
      - { name: Meena Devi, phone: "9810000002", balance: 18250, status: Late }
actions:
  settle: { label: Settle, list: customers, set: { status: Settled, balance: 0 } }
` },
  { say: "a reading list with books and what stage I am at",
    reply: `name: Reading list
icon: book-open-variant
color: "#00695c"
lists:
  books:
    title: title
    fields:
      title: text
      author: text
      stage: [Want, Reading, Finished]
      rating: slider
      notes: longtext
    views: [list, board, gallery]
    seed:
      - { title: Godaan, author: Premchand, stage: Reading, rating: 8, notes: "" }
      - { title: The Gift of Anger, author: Arun Gandhi, stage: Want, rating: 0, notes: "" }
` },
  { say: "a gym workout log with weekly volume",
    reply: `name: Workout log
icon: dumbbell
color: "#37474f"
lists:
  sets:
    title: exercise
    noun: Set
    fields:
      exercise: text
      reps: number
      weight: number
      date: date
    views: [table, calendar]
    seed:
      - { exercise: Squat, reps: 5, weight: 60, date: "2026-12-12" }
      - { exercise: Bench press, reps: 8, weight: 40, date: "2026-12-13" }
stats:
  - { label: Total reps, sum: sets.reps }
` },
];
