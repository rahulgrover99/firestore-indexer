# Firestore Indexer

A VS Code extension that automatically analyzes Python code to suggest and generate Firestore database indexes, preventing runtime errors and improving query performance.

## What It Does

Firestore Indexer scans your Python code to identify Firestore queries that require composite indexes. It automatically generates the necessary `firestore.indexes.json` configuration for both **collection** and **collection group** queries, saving you time and preventing common Firestore performance issues.

## Why This Matters

Firestore requires composite indexes for queries with:
- Multiple `.where()` clauses
- `.order_by()` on fields different from inequality filters
- Complex query patterns

Without proper indexes, these queries fail at runtime with error messages. This extension prevents that by proactively analyzing your code and suggesting the right indexes.

## Features

- **Smart Detection**: Automatically identifies queries that likely need composite indexes
- **Pattern Recognition**: Uses advanced regex to parse Firestore query patterns
- **Automatic Generation**: Creates properly formatted index definitions in Firestore format
- **Duplicate Prevention**: Avoids suggesting indexes that already exist
- **User Control**: Shows what it found and asks permission before making changes
- **File Integration**: Automatically manages `firestore.indexes.json` in your workspace
- **Review Mode**: Opens generated files for easy review and modification

## How It Works

1. **Activate**: Run the "Suggest Indexes" command from the command palette
2. **Analyze**: The extension scans your active Python file for Firestore queries
3. **Detect**: It identifies queries requiring composite indexes using pattern matching
4. **Generate**: Creates properly formatted index definitions
5. **Update**: Adds new indexes to `firestore.indexes.json` (with your permission)
6. **Review**: Opens the file for you to review and modify if needed

## Usage

1. Open a Python file containing Firestore queries
2. Press `Cmd+Shift+P` (macOS) or `Ctrl+Shift+P` (Windows/Linux)
3. Type "Suggest Indexes" and select the command
4. Review the suggested indexes and click "Add Indexes" to apply them
5. The extension will update your `firestore.indexes.json` file

## Requirements

- VS Code 1.103.0 or higher
- Python files with Firestore queries
- `firestore.indexes.json` file in your workspace root (will be created if missing)

## Supported Query Patterns

The extension detects both **collection** and **collection group** queries with flexible pattern matching:

### Collection Queries
```python
# Basic collection queries
db.collection('users').where('age', '>', 18).where('status', '==', 'active').order_by('name')

# Order by different field than inequality filter
db.collection('posts').where('category', '==', 'tech').order_by('created_at', direction=firestore.Query.DESCENDING)

# Complex queries requiring composite indexes
db.collection('orders').where('status', '==', 'pending').where('amount', '>', 100).order_by('created_at')

# Nested collection queries (subcollections)
query = (
    db.collection("users")
    .document("admin_user_id")
    .collection("sign_in_requests")
    .where(filter=FieldFilter("requested_for_user_id", "==", "target_user_id"))
    .order_by("verified_at_unix", direction=Query.DESCENDING)
)
```

### Collection Group Queries
```python
# Collection group queries (across all subcollections)
db.collectionGroup('comments').where('author', '==', 'user123').order_by('created_at')

# Collection group with multiple filters
db.collectionGroup('posts').where('category', '==', 'tech').where('status', '==', 'published').order_by('created_at')
```

### Advanced Features
- **Flexible Pattern Matching**: Detects queries with additional method calls between collection and where clauses
- **Nested Collection Support**: Handles subcollection queries with `.document()` calls
- **Smart Index Detection**: Automatically determines when composite indexes are needed
- **Field Extraction**: Intelligently parses field names from complex where clause structures

## Extension Settings

This extension contributes the following command:
* `firestore-indexer.suggestIndexes`: Analyzes the current Python file and suggests Firestore indexes

## Known Issues

- Currently only supports Python files
- Requires Firestore queries to follow the standard pattern with `.collection()`, `.where()`, and `.order_by()`
- Index suggestions are based on pattern matching and may not cover all edge cases

## Release Notes

### 0.0.1
- Initial release
- Basic Firestore query pattern detection
- Automatic index generation
- Integration with `firestore.indexes.json`

## Contributing

This extension is designed to help developers avoid common Firestore pitfalls. If you find patterns that aren't being detected or have suggestions for improvements, please open an issue or contribute to the project.

## For More Information

* [Firestore Indexing Documentation](https://firebase.google.com/docs/firestore/query-data/indexing)
* [VS Code Extension API](https://code.visualstudio.com/api)
* [Firestore Query Limitations](https://firebase.google.com/docs/firestore/query-data/queries#query_limitations)

---

**Enjoy hassle-free Firestore indexing!** 🚀
