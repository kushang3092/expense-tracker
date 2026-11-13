const mongoose = require("mongoose")

const Budget = require("../models/Budget")
const Expense = require("../models/Expense")
const Income = require("../schemas/Income")
const {
  buildCategoryTotals,
  buildIncomeSourceTotals,
  calculateSavingsRate,
  getMonthKey,
  getMonthLabel,
  sumAmounts,
} = require("./analytics")

const RESULT_LIMIT = 50

const toolDefinitions = [
  {
    type: "function",
    function: {
      name: "search_expenses",
      description:
        "Search the signed-in user's expenses by category, date range, amount, or description text.",
      parameters: {
        type: "object",
        properties: {
          category: { type: "string", description: "Expense category such as Food or Transport" },
          startDate: { type: "string", description: "Inclusive start date YYYY-MM-DD" },
          endDate: { type: "string", description: "Inclusive end date YYYY-MM-DD" },
          month: { type: "string", description: "Month filter YYYY-MM" },
          minAmount: { type: "number" },
          maxAmount: { type: "number" },
          text: { type: "string", description: "Search in description" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "search_income",
      description: "Search the signed-in user's income by source, date range, amount, or description.",
      parameters: {
        type: "object",
        properties: {
          source: { type: "string" },
          startDate: { type: "string", description: "Inclusive start date YYYY-MM-DD" },
          endDate: { type: "string", description: "Inclusive end date YYYY-MM-DD" },
          month: { type: "string", description: "Month filter YYYY-MM" },
          minAmount: { type: "number" },
          maxAmount: { type: "number" },
          text: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_budgets",
      description: "Get the signed-in user's category budgets, optionally for one month.",
      parameters: {
        type: "object",
        properties: {
          month: { type: "string", description: "Month YYYY-MM" },
          category: { type: "string" },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_monthly_summary",
      description: "Get totals, category mix, income sources, and savings rate for one month.",
      parameters: {
        type: "object",
        properties: {
          month: { type: "string", description: "Month YYYY-MM. Defaults to the current month." },
        },
      },
    },
  },
]

function toUserId(userId) {
  if (mongoose.Types.ObjectId.isValid(userId)) {
    return new mongoose.Types.ObjectId(String(userId))
  }

  return userId
}

function normalizeMonth(month) {
  if (!month || typeof month !== "string") {
    return null
  }

  if (/^\d{4}-\d{2}$/.test(month)) {
    return month
  }

  const lower = month.trim().toLowerCase()
  if (lower.includes("this month") || lower.includes("current")) {
    return getMonthKey(new Date())
  }

  if (lower.includes("last month")) {
    const date = new Date()
    date.setMonth(date.getMonth() - 1)
    return getMonthKey(date)
  }

  return null
}

function parseDateBound(value, endOfDay) {
  if (!value || typeof value !== "string") {
    return null
  }

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return null
  }

  if (endOfDay && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    date.setHours(23, 59, 59, 999)
  }

  return date
}

function monthDateRange(month) {
  if (!month || !/^\d{4}-\d{2}$/.test(month)) {
    return null
  }

  const [year, monthNumber] = month.split("-").map(Number)
  const start = new Date(year, monthNumber - 1, 1)
  const end = new Date(year, monthNumber, 0, 23, 59, 59, 999)
  return { start, end }
}

function buildDateFilter(args = {}) {
  const fromMonth = monthDateRange(normalizeMonth(args.month) || args.month)
  const startDate = parseDateBound(args.startDate, false) || fromMonth?.start
  const endDate = parseDateBound(args.endDate, true) || fromMonth?.end

  if (!startDate && !endDate) {
    return null
  }

  const date = {}
  if (startDate) date.$gte = startDate
  if (endDate) date.$lte = endDate
  return date
}

function serializeExpense(expense) {
  return {
    id: String(expense._id),
    amount: Number(expense.amount || 0),
    category: expense.category,
    description: expense.description || "",
    date: expense.date,
  }
}

function serializeIncome(income) {
  return {
    id: String(income._id),
    amount: Number(income.amount || 0),
    source: income.source,
    description: income.description || "",
    date: income.date,
  }
}

function serializeBudget(budget) {
  return {
    id: String(budget._id),
    category: budget.category,
    limit: Number(budget.limit || 0),
    month: budget.month,
  }
}

async function searchExpenses(userId, args = {}) {
  const query = { userId: toUserId(userId) }
  const date = buildDateFilter(args)
  if (date) query.date = date
  if (args.category) query.category = args.category
  if (args.minAmount !== undefined || args.maxAmount !== undefined) {
    query.amount = {}
    if (args.minAmount !== undefined) query.amount.$gte = Number(args.minAmount)
    if (args.maxAmount !== undefined) query.amount.$lte = Number(args.maxAmount)
  }
  if (args.text) {
    query.description = { $regex: String(args.text), $options: "i" }
  }

  const items = await Expense.find(query).sort({ date: -1 }).limit(RESULT_LIMIT).lean()
  const serialized = items.map(serializeExpense)

  return {
    found: serialized.length > 0,
    count: serialized.length,
    total: sumAmounts(serialized),
    items: serialized,
  }
}

async function searchIncome(userId, args = {}) {
  const query = { userId: toUserId(userId) }
  const date = buildDateFilter(args)
  if (date) query.date = date
  if (args.source) query.source = { $regex: String(args.source), $options: "i" }
  if (args.minAmount !== undefined || args.maxAmount !== undefined) {
    query.amount = {}
    if (args.minAmount !== undefined) query.amount.$gte = Number(args.minAmount)
    if (args.maxAmount !== undefined) query.amount.$lte = Number(args.maxAmount)
  }
  if (args.text) {
    query.description = { $regex: String(args.text), $options: "i" }
  }

  const items = await Income.find(query).sort({ date: -1 }).limit(RESULT_LIMIT).lean()
  const serialized = items.map(serializeIncome)

  return {
    found: serialized.length > 0,
    count: serialized.length,
    total: sumAmounts(serialized),
    items: serialized,
  }
}

async function getBudgets(userId, args = {}) {
  const query = { userId: toUserId(userId) }
  const month = normalizeMonth(args.month)
  if (month) {
    query.month = month
  }
  if (args.category) {
    query.category = args.category
  }

  const items = await Budget.find(query).sort({ month: -1, category: 1 }).lean()
  const serialized = items.map(serializeBudget)

  return {
    found: serialized.length > 0,
    count: serialized.length,
    items: serialized,
  }
}

async function getMonthlySummary(userId, args = {}) {
  const month = normalizeMonth(args.month) || getMonthKey(new Date())
  const range = monthDateRange(month)
  const dateFilter = { $gte: range.start, $lte: range.end }
  const scopedUserId = toUserId(userId)

  const [expenses, income, budgets] = await Promise.all([
    Expense.find({ userId: scopedUserId, date: dateFilter }).lean(),
    Income.find({ userId: scopedUserId, date: dateFilter }).lean(),
    Budget.find({ userId: scopedUserId, month }).lean(),
  ])

  const expenseTotal = sumAmounts(expenses)
  const incomeTotal = sumAmounts(income)
  const categoryTotals = buildCategoryTotals(expenses)
  const incomeSourceTotals = buildIncomeSourceTotals(income)

  return {
    found: expenses.length > 0 || income.length > 0 || budgets.length > 0,
    month,
    label: getMonthLabel(month),
    expenseTotal,
    incomeTotal,
    savingsRate: calculateSavingsRate(incomeTotal, expenseTotal),
    expenseCount: expenses.length,
    incomeCount: income.length,
    categoryTotals,
    incomeSourceTotals,
    budgets: budgets.map((budget) => {
      const spent = expenses
        .filter((expense) => expense.category === budget.category)
        .reduce((sum, expense) => sum + Number(expense.amount || 0), 0)

      return {
        category: budget.category,
        limit: Number(budget.limit || 0),
        spent,
        remaining: Number(budget.limit || 0) - spent,
      }
    }),
  }
}

const toolExecutors = {
  search_expenses: searchExpenses,
  search_income: searchIncome,
  get_budgets: getBudgets,
  get_monthly_summary: getMonthlySummary,
}

async function executeTool(name, userId, args) {
  const executor = toolExecutors[name]
  if (!executor) {
    return { found: false, error: `Unknown tool: ${name}` }
  }

  return executor(userId, args && typeof args === "object" ? args : {})
}

module.exports = {
  executeTool,
  toolDefinitions,
}
