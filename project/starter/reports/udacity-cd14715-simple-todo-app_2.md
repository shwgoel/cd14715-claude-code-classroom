# 🔍 Code Review Report

## Summary

| Metric | Value |
|--------|-------|
| **Overall Score** | 20/100 |
| **Files Reviewed** | 1 |
| **Critical Issues** | 3 |
| **High Priority Tests** | 6 |
| **Refactoring Opportunities** | 4 |

## 🎯 Top Recommendations

1. 🚨 **security**: Do not merge until searchTodos, searchTodosByStatus and getTodosByUser use parameterized queries. These are the three SQL injection findings. getTodosByUser also needs an authorization check that the caller may read the requested userId.
   - Files: src/todo.ts

2. 🚨 **testing**: Add tests for the three new search functions that assert on the SQL text and params passed to db.query, including injection payloads that must appear only in params. Existing tests in todo.test.ts do not cover them.
   - Files: src/todo.test.ts, src/todo.ts

3. ⚠️ **correctness**: Change searchTodosByStatus to take a boolean (or validate string input at the boundary) instead of a raw string.
   - Files: src/todo.ts

4. ⚠️ **testing**: Add tests for createTodo, updateTodoStatus and deleteTodo. createTodo is imported by the test file but never called.
   - Files: src/todo.test.ts

5. 📝 **performance**: Add pagination with a maximum page size and reject empty keywords. Leading-wildcard LIKE forces full scans, so plan an index if search volume grows.
   - Files: src/todo.ts

## 📁 File Details

### 📄 `src/todo.ts`

**Quality Score:** 20/100 | **Coverage:** ~18%

#### Issues (7)
  - Line 121: `critical` searchTodos interpolates `keyword` directly into a SQL string (title and description LIKE clauses) with no parameter binding. Input such as "' OR '1'='1" or a UNION payload alters the query structure.
  - Line 132: `critical` searchTodosByStatus concatenates the `completed` string into the SQL with no quoting or validation. Payloads such as "1 OR 1=1" or "0; DROP TABLE todos" are injectable.
  - Line 143: `critical` getTodosByUser interpolates `userId` into a SQL string. A value like "x' OR '1'='1" returns other users' todos, so this is both injection and an authorization bypass.

  *...and 4 more*

#### Test Gaps (9)
  - `searchTodos(keyword)` (critical priority)
  - `searchTodosByStatus(completed)` (critical priority)

  *...and 7 more*

#### Refactoring Opportunities (4)
  - **pattern-improvement**: Replace string interpolation and concatenation with parameterized queries, matching the $1/$2 pattern used by createTodo, getTodoById, updateTodoStatus and deleteTodo. This is a correctness and security fix that also brings the file into line with its own convention.
  - **simplify**: completed is typed as string although Todo.completed is boolean. Change the parameter type to boolean. If the value arrives as a string from a caller, parse it at that boundary.

  *...and 2 more*

---

*Generated at 2026-12-30T00:00:00Z • Duration: 107217ms*
