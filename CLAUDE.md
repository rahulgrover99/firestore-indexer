# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

This is a VS Code extension called "Firestore Indexer" that analyzes Python code to automatically suggest and generate Firestore database indexes. The extension prevents runtime errors by identifying queries that require composite indexes and generating the necessary `firestore.indexes.json` configuration.

## Development Commands

### Build and Package
- `npm run compile` - Compile TypeScript and run lint/type checks
- `npm run package` - Build production bundle with type checking and linting
- `npm run watch` - Watch mode for development (runs esbuild and tsc watchers in parallel)

### Type Checking and Linting
- `npm run check-types` - Run TypeScript type checking without emitting files
- `npm run lint` - Run ESLint on source files

### Testing
- `npm run test` - Run the full test suite (compiles tests, builds extension, lints, then runs tests)
- `npm run compile-tests` - Compile test files to `out/` directory
- `npm run pretest` - Pre-test setup (compile tests, build extension, lint)

### Development Workflow
Use `npm run watch` during development to automatically rebuild on file changes. The extension uses esbuild for fast compilation.

## Architecture

### Core Components

**Extension Entry Point** (`src/extension.ts`)
- Registers the `firestore-indexer.suggestIndexes` command
- Main activation function that validates editor state and file type
- Only activates for Python files

**Robust Python Parser**
- `parsePythonFunctions()` - Line-by-line Python parser that understands indentation rules
- Handles multi-line function signatures, decorators, and complex function definitions
- Properly extracts function bodies by tracking indentation levels
- Skips empty lines and comments when determining function boundaries

**Query Analysis Engine**
- `findPotentialIndexes()` - Main analysis function that processes each function separately
- `findFirestoreQueries()` - Identifies Firestore queries within function bodies
- `normalizePythonCode()` - Handles multi-line statements and code continuation
- Supports both collection and collection group queries
- Handles multiple query patterns: standard `.where()`, `FieldFilter` syntax, and variable-based queries

**Enhanced Query Detection**
- `parseFirestoreQuery()` - Robust pattern matching for various Firestore query formats
- `parseWhereClauses()` - Handles standard and FieldFilter where clause patterns
- `parseOrderByClauses()` - Detects order by clauses with direction specifications
- Supports collection references using constants (e.g., `ADMIN_PERMISSION_REQUESTS_COLLECTION`)

**Index Generation Logic**
- `buildIndexFields()` - Constructs index field arrays according to Firestore rules
- Follows Firestore's required field order: equality filters → inequality filter → order by fields
- Prevents duplicate field entries in indexes
- `determineIfIndexNeeded()` - Improved logic for when composite indexes are required

### Query Pattern Detection

The extension recognizes these Firestore query patterns:

**Basic Collection Queries:**
```python
db.collection('users').where('field', 'op', value).order_by('field')
```

**Collection Group Queries:**
```python
db.collectionGroup('posts').where('field', 'op', value)
```

**FieldFilter Syntax:**
```python
.where(filter=FieldFilter("field", "op", value))
```

**Constant-based Collection References:**
```python
query = db.collection(ADMIN_PERMISSION_REQUESTS_COLLECTION)
```

**Multi-line Query Patterns:**
```python
query = (
    db.collection("users")
    .where("status", "==", "active")
    .order_by("created_at", direction=Query.DESCENDING)
)
```

**Conditional Query Building:**
```python
query = db.collection('requests')
if status_filter:
    query = query.where("status", "==", status_filter)
query = query.order_by("requested_at_unix", direction=Query.DESCENDING)
```

### Index Requirements Logic

Indexes are suggested when queries have:
- Multiple `.where()` clauses (composite index needed)
- Collection group queries with any filters or ordering (always need indexes)
- Single where clause with order by on different field
- Inequality filters (`>`, `<`, `>=`, `<=`, `!=`, `not-in`) combined with order by on different fields
- Multiple order by fields
- Complex operators (`array-contains-any`, `in`, `not-in`) with additional ordering
- Any query that would fail without a composite index in Firestore

### Data Structures

- `FirestoreIndex` - Complete index definition with collection group, query scope, and fields
- `IndexField` - Individual field in an index with path and sort order
- `WhereClause` / `OrderByClause` - Parsed query components

## Extension Configuration

The extension contributes one command accessible through VS Code's command palette:
- `Firestore: Suggest Firestore Indexes` - Analyzes current Python file

Command only appears when a Python file is active (`resourceLangId == python`).

## Supported Python Patterns

The parser handles:
- Regular function definitions: `def function_name():`
- Async functions: `async def function_name():`
- Decorated functions with `@router.get()`, `@app.post()`, etc.
- Multi-line function signatures
- Functions with complex type annotations
- Nested functions and class methods

## Output Format

The extension generates index suggestions in Firestore's `firestore.indexes.json` format:
```json
{
  "indexes": [
    {
      "collectionGroup": "collection_name",
      "queryScope": "COLLECTION" | "COLLECTION_GROUP",
      "fields": [
        {
          "fieldPath": "field_name",
          "order": "ASCENDING" | "DESCENDING"
        }
      ]
    }
  ],
  "fieldOverrides": []
}
```

Results are displayed in a new untitled document for review before manual integration into the project's `firestore.indexes.json` file.

## Troubleshooting

If the extension doesn't detect your queries:
1. Ensure your Python file contains properly indented function definitions
2. Check that Firestore queries use supported patterns (see Query Pattern Detection)
3. Verify that collection names are either string literals or recognizable constants
4. Make sure queries have actual filtering or ordering operations (simple `.collection()` calls are ignored)