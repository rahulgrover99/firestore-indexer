// The module 'vscode' contains the VS Code extensibility API
import * as vscode from 'vscode';
// NOTE: fs and path imports are removed as they are no longer needed.

// Interface to define the structure of a Firestore index field
interface IndexField {
    fieldPath: string;
    order?: 'ASCENDING' | 'DESCENDING';
    arrayConfig?: 'CONTAINS';
}

// Interface for the structure of a single index definition
interface FirestoreIndex {
    collectionGroup: string;
    queryScope: 'COLLECTION' | 'COLLECTION_GROUP';
    fields: IndexField[];
}

// Interfaces for structured query analysis
interface WhereClause {
    field: string;
    operator: string;
}
interface OrderByClause {
    field: string;
    direction: 'ASCENDING' | 'DESCENDING';
}

// Interface for parsed function information
interface ParsedFunction {
    name: string;
    startLine: number;
    endLine: number;
    body: string;
    indentLevel: number;
}

// Interface for parsed query information
interface ParsedQuery {
    collectionName: string;
    queryScope: 'COLLECTION' | 'COLLECTION_GROUP';
    whereClauses: WhereClause[];
    orderByClauses: OrderByClause[];
    rawText: string;
}

// Main function that is called when the extension is activated
export function activate(context: vscode.ExtensionContext) {
    let disposable = vscode.commands.registerCommand('firestore-indexer.suggestIndexes', async () => {
        const editor = vscode.window.activeTextEditor;
        if (!editor) {
            vscode.window.showWarningMessage('No active editor found. Please open a Python file.');
            return;
        }
        if (editor.document.languageId !== 'python') {
            vscode.window.showWarningMessage('This command is only for Python files.');
            return;
        }

        const documentText = editor.document.getText();
        const suggestedIndexes = findPotentialIndexes(documentText);

        if (suggestedIndexes.length === 0) {
            vscode.window.showInformationMessage('No new composite indexes needed for the queries in this file.');
            return;
        }

        await suggestIndexes(suggestedIndexes);
    });

    context.subscriptions.push(disposable);
}

/**
 * Parses Python code to find Firestore indexes using a more robust approach.
 * @param pythonCode The Python code as a string.
 * @returns An array of FirestoreIndex objects.
 */
function findPotentialIndexes(pythonCode: string): FirestoreIndex[] {
    const indexes: FirestoreIndex[] = [];
    const foundSignatures = new Set<string>();

    // Parse functions using a more robust line-by-line approach
    const functions = parsePythonFunctions(pythonCode);
    
    for (const func of functions) {
        // Find all Firestore queries in this function
        const queries = findFirestoreQueries(func.body);
        
        for (const query of queries) {
            const needsIndex = determineIfIndexNeeded(query);
            
            if (needsIndex) {
                const fields = buildIndexFields(query.whereClauses, query.orderByClauses);
                
                if (fields.length > 1) {
                    const signature = `${query.queryScope}-${query.collectionName}-${fields.map(f => `${f.fieldPath}(${f.order})`).join('-')}`;
                    if (!foundSignatures.has(signature)) {
                        foundSignatures.add(signature);
                        indexes.push({
                            collectionGroup: query.collectionName,
                            queryScope: query.queryScope,
                            fields: fields
                        });
                    }
                }
            }
        }
    }
    return indexes;
}

/**
 * Parses Python code to extract function definitions and their bodies.
 * Uses line-by-line parsing to properly handle Python indentation.
 */
function parsePythonFunctions(code: string): ParsedFunction[] {
    const lines = code.split(/\r?\n/);
    const functions: ParsedFunction[] = [];
    
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();
        
        // Look for function definitions (including async)
        const funcMatch = line.match(/^(\s*)(?:async\s+)?def\s+(\w+)\s*\(/);
        if (funcMatch) {
            const indentLevel = funcMatch[1].length;
            const funcName = funcMatch[2];
            const startLine = i;
            
            // Find where the function signature ends (look for the colon)
            let signatureEndLine = i;
            let foundColon = line.includes(':');
            let parenCount = (line.match(/\(/g) || []).length - (line.match(/\)/g) || []).length;
            
            // If the function signature spans multiple lines, find where it ends
            if (!foundColon || parenCount > 0) {
                for (let k = i + 1; k < lines.length; k++) {
                    const currentLine = lines[k];
                    parenCount += (currentLine.match(/\(/g) || []).length - (currentLine.match(/\)/g) || []).length;
                    
                    if (currentLine.includes(':') && parenCount <= 0) {
                        foundColon = true;
                        signatureEndLine = k;
                        break;
                    }
                }
            }
            
            if (!foundColon) { continue; } // Skip if we can't find the function signature end
            
            // Start looking for function body after the signature
            let bodyStartLine = signatureEndLine + 1;
            
            // Skip any docstring at the beginning of the function
            while (bodyStartLine < lines.length) {
                const bodyLine = lines[bodyStartLine];
                const bodyTrimmed = bodyLine.trim();
                
                // If it's an empty line or comment, skip it
                if (bodyTrimmed === '' || bodyTrimmed.startsWith('#')) {
                    bodyStartLine++;
                    continue;
                }
                
                // If it's a docstring, skip it
                if (bodyTrimmed.startsWith('"""') || bodyTrimmed.startsWith("'''")) {
                    // Find the end of the docstring
                    const docstringMarker = bodyTrimmed.startsWith('"""') ? '"""' : "'''";
                    
                    // Check if docstring ends on the same line
                    if (bodyTrimmed.length > 3 && bodyTrimmed.endsWith(docstringMarker)) {
                        bodyStartLine++;
                        break;
                    } else {
                        // Multi-line docstring
                        bodyStartLine++;
                        while (bodyStartLine < lines.length && !lines[bodyStartLine].includes(docstringMarker)) {
                            bodyStartLine++;
                        }
                        bodyStartLine++; // Skip the closing docstring line
                        break;
                    }
                }
                
                // Found actual function content
                break;
            }
            
            // Find the end of this function by looking for the next line with same or less indentation
            let endLine = lines.length - 1;
            
            for (let j = bodyStartLine; j < lines.length; j++) {
                const nextLine = lines[j];
                const nextTrimmed = nextLine.trim();
                
                // Skip empty lines and comments
                if (nextTrimmed === '' || nextTrimmed.startsWith('#')) { continue; }
                
                const nextIndent = nextLine.length - nextLine.trimStart().length;
                
                // If we find a line with same or less indentation than the function def, function ends
                if (nextIndent <= indentLevel) {
                    endLine = j - 1;
                    break;
                }
            }
            
            // Extract function body (everything after the signature and docstring)
            const bodyLines = lines.slice(bodyStartLine, endLine + 1);
            const body = bodyLines.join('\n');
            
            // Only add functions that have actual content
            if (body.trim()) {
                functions.push({
                    name: funcName,
                    startLine,
                    endLine,
                    body,
                    indentLevel
                });
            }
        }
    }
    
    return functions;
}

/**
 * Finds all Firestore queries within a function body.
 */
function findFirestoreQueries(functionBody: string): ParsedQuery[] {
    const queries: ParsedQuery[] = [];
    
    // First, try to find complete query chains in normalized code
    const normalizedBody = normalizePythonCode(functionBody);
    const queryPatterns = findQueryPatterns(normalizedBody);
    
    for (const pattern of queryPatterns) {
        const query = parseFirestoreQuery(pattern);
        if (query) {
            queries.push(query);
        }
    }
    
    // If no complete queries found, try to reconstruct queries from multi-line patterns
    if (queries.length === 0) {
        const reconstructedQueries = reconstructMultiLineQueries(functionBody);
        queries.push(...reconstructedQueries);
    }
    
    return queries;
}

/**
 * Reconstructs Firestore queries from multi-line, variable-based patterns.
 */
function reconstructMultiLineQueries(functionBody: string): ParsedQuery[] {
    const queries: ParsedQuery[] = [];
    const lines = functionBody.split(/\r?\n/);
    
    // Track query variables and their operations
    const queryVariables = new Map<string, QueryInfo>();
    
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line || line.startsWith('#')) { continue; }
        
        // Look for initial collection assignment: query = db.collection(...) or query = ( db.collection...
        const collectionMatch = line.match(/(\w+)\s*=\s*\(?\s*db\.(collection(?:_group|Group)?)\(\s*([A-Z_][A-Z0-9_]*|['"]([\w.\-_]+)['"])\s*\)/);
        if (collectionMatch) {
            const varName = collectionMatch[1];
            const isCollectionGroup = collectionMatch[2] === 'collectionGroup' || collectionMatch[2] === 'collection_group';
            const collectionName = collectionMatch[4] || collectionMatch[3]; // quoted or constant
            
            queryVariables.set(varName, {
                collectionName: collectionName.replace(/['"]]/g, ''),
                isCollectionGroup,
                whereClauses: [],
                orderByClauses: [],
                hasLimit: false
            });
            continue;
        }
        
        // Look for separate assignment and collection lines: query = ( followed by db.collection...
        const assignmentMatch = line.match(/(\w+)\s*=\s*\(\s*$/);
        if (assignmentMatch && i + 1 < lines.length) {
            const varName = assignmentMatch[1];
            const nextLine = lines[i + 1].trim();
            const nextCollectionMatch = nextLine.match(/db\.(collection(?:_group|Group)?)\(\s*([A-Z_][A-Z0-9_]*|['"]([\w.\-_]+)['"])\s*\)/);
            
            if (nextCollectionMatch) {
                const isCollectionGroup = nextCollectionMatch[1] === 'collectionGroup' || nextCollectionMatch[1] === 'collection_group';
                const collectionName = nextCollectionMatch[3] || nextCollectionMatch[2]; // quoted or constant
                
                queryVariables.set(varName, {
                    collectionName: collectionName.replace(/['"]]]/g, ''),
                    isCollectionGroup,
                    whereClauses: [],
                    orderByClauses: [],
                    hasLimit: false
                });
                i++; // Skip the next line since we processed it
                continue;
            }
        }
        
        // Look for query modifications: query = query.where(...) or query.where(...)
        for (const [varName, queryInfo] of queryVariables) {
            // Pattern: varName = varName.where(...)
            const reassignWhereMatch = line.match(new RegExp(`${varName}\\s*=\\s*${varName}\\.where\\(`));
            // Pattern: varName.where(...) (direct call)
            const directWhereMatch = line.match(new RegExp(`${varName}\\.where\\(`));
            
            if (reassignWhereMatch || directWhereMatch) {
                const whereClauses = parseWhereClauses(line);
                queryInfo.whereClauses.push(...whereClauses);
            }
            
            // Also check for method calls that are part of the multi-line query
            if (line.includes('.where(')) {
                const whereClauses = parseWhereClauses(line);
                queryInfo.whereClauses.push(...whereClauses);
            }
            
            // Pattern: varName = varName.order_by(...)
            const reassignOrderMatch = line.match(new RegExp(`${varName}\\s*=\\s*${varName}\\.order_by\\(`));
            const directOrderMatch = line.match(new RegExp(`${varName}\\.order_by\\(`));
            
            if (reassignOrderMatch || directOrderMatch) {
                const orderClauses = parseOrderByClauses(line);
                queryInfo.orderByClauses.push(...orderClauses);
            }
            
            // Also check for method calls that are part of the multi-line query
            if (line.includes('.order_by(')) {
                const orderClauses = parseOrderByClauses(line);
                queryInfo.orderByClauses.push(...orderClauses);
            }
            
            // Pattern: varName = varName.limit(...)
            const limitMatch = line.match(new RegExp(`${varName}\\s*=\\s*${varName}\\.limit\\(`));
            if (limitMatch) {
                queryInfo.hasLimit = true;
            }
        }
    }
    
    // Convert tracked queries to ParsedQuery objects
    for (const [varName, queryInfo] of queryVariables) {
        if (queryInfo.whereClauses.length > 0 || queryInfo.orderByClauses.length > 0) {
            queries.push({
                collectionName: queryInfo.collectionName,
                queryScope: queryInfo.isCollectionGroup ? 'COLLECTION_GROUP' : 'COLLECTION',
                whereClauses: queryInfo.whereClauses,
                orderByClauses: queryInfo.orderByClauses,
                rawText: `${varName} query reconstruction`
            });
        }
    }
    
    return queries;
}

// Helper interface for tracking query information
interface QueryInfo {
    collectionName: string;
    isCollectionGroup: boolean;
    whereClauses: WhereClause[];
    orderByClauses: OrderByClause[];
    hasLimit: boolean;
}

/**
 * Normalizes Python code by joining continuation lines and removing excessive whitespace.
 */
function normalizePythonCode(code: string): string {
    const lines = code.split(/\r?\n/);
    const normalized: string[] = [];
    let currentStatement = '';
    let inParentheses = false;
    
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();
        
        if (trimmed === '' || trimmed.startsWith('#')) { continue; }
        
        currentStatement += (currentStatement ? ' ' : '') + trimmed;
        
        // Count parentheses to track multi-line statements
        const openParens = (currentStatement.match(/\(/g) || []).length;
        const closeParens = (currentStatement.match(/\)/g) || []).length;
        const openBrackets = (currentStatement.match(/\[/g) || []).length;
        const closeBrackets = (currentStatement.match(/\]/g) || []).length;
        
        const endsWithDot = trimmed.endsWith('.');
        const endsWithComma = trimmed.endsWith(',');
        const endsWithBackslash = trimmed.endsWith('\\');
        
        // Check if we're inside parentheses or brackets
        inParentheses = (openParens > closeParens) || (openBrackets > closeBrackets);
        
        // Continue if:
        // - Line ends with dot, comma, or backslash
        // - We're inside unmatched parentheses/brackets
        // - Line ends with operators like 'and', 'or', etc.
        const continuesNextLine = endsWithDot || endsWithComma || endsWithBackslash || inParentheses ||
                                 trimmed.endsWith(' and') || trimmed.endsWith(' or') || 
                                 trimmed.endsWith(' +') || trimmed.endsWith(' -');
        
        // If statement is complete, add it
        if (!continuesNextLine) {
            normalized.push(currentStatement);
            currentStatement = '';
            inParentheses = false;
        }
    }
    
    // Add any remaining statement
    if (currentStatement) {
        normalized.push(currentStatement);
    }
    
    return normalized.join('\n');
}

/**
 * Finds potential Firestore query patterns in normalized code.
 * Looks for complete query chains that can be parsed as single statements.
 */
function findQueryPatterns(code: string): string[] {
    const patterns: string[] = [];
    const lines = code.split(/\r?\n/);
    
    for (const line of lines) {
        // Look for lines that contain various Firestore patterns
        const hasDbCollection = /\bdb\.collection(?:_group|Group)?\s*\(/i.test(line);
        const hasFirestoreRef = /\w+\.collection(?:_group|Group)?\s*\(/i.test(line);
        
        // Include lines with collection references and query operations
        if (hasDbCollection || hasFirestoreRef) {
            // Check if this line has query operations or is a complete query assignment
            if (line.includes('.where') || line.includes('.order_by') || 
                line.includes('FieldFilter') || line.includes('= (') || 
                line.includes('query =')) {
                patterns.push(line.trim());
            }
        }
    }
    
    return patterns;
}

/**
 * Parses a single Firestore query pattern into structured data.
 */
function parseFirestoreQuery(queryText: string): ParsedQuery | null {
    try {
        // Extract collection information with multiple patterns
        let collectionMatch = queryText.match(/\bdb\.(collection(?:Group)?)\(\s*['"]([\w.\-_]+)['"]\s*\)/);
        
        // Try alternative pattern with variables or constants
        if (!collectionMatch) {
            collectionMatch = queryText.match(/\bdb\.(collection(?:Group)?)\(\s*([A-Z_][A-Z0-9_]*|\w+)\s*\)/);
        }
        
        // Try pattern with other database references
        if (!collectionMatch) {
            collectionMatch = queryText.match(/(\w+)\.(collection(?:Group)?)\(\s*['"]([\w.\-_]+)['"]\s*\)/);
        }
        
        // Try to match assignment patterns like "query = db.collection(...)"
        if (!collectionMatch) {
            collectionMatch = queryText.match(/=\s*db\.(collection(?:Group)?)\(\s*([A-Z_][A-Z0-9_]*|['"]([\w.\-_]+)['"])\s*\)/);
        }
        
        if (!collectionMatch) { return null; }
        
        const isCollectionGroup = collectionMatch[1]?.toLowerCase().includes('group') || collectionMatch[2]?.toLowerCase().includes('group');
        let collectionName: string;
        
        if (collectionMatch[3]) {
            // Pattern with database reference or quoted string
            collectionName = collectionMatch[3];
        } else if (collectionMatch[2]) {
            // Standard db.collection pattern with variable or quoted string
            collectionName = collectionMatch[2].replace(/['"]]/g, ''); // Remove quotes if present
        } else {
            return null;
        }
        
        if (!collectionName) { return null; }
        
        const queryScope: 'COLLECTION' | 'COLLECTION_GROUP' = isCollectionGroup ? 'COLLECTION_GROUP' : 'COLLECTION';
        
        // Parse where clauses
        const whereClauses = parseWhereClauses(queryText);
        
        // Parse order by clauses
        const orderByClauses = parseOrderByClauses(queryText);
        
        // Only return if we found actual query operations
        if (whereClauses.length === 0 && orderByClauses.length === 0) {
            // Check if this is just a simple collection reference without query operations
            if (!queryText.includes('.where') && !queryText.includes('.order_by') && !queryText.includes('.limit')) {
                return null;
            }
        }
        
        return {
            collectionName,
            queryScope,
            whereClauses,
            orderByClauses,
            rawText: queryText
        };
    } catch (error) {
        console.error('Error parsing query:', error);
        return null;
    }
}

/**
 * Parses where clauses from query text with enhanced pattern matching.
 */
function parseWhereClauses(queryText: string): WhereClause[] {
    const whereClauses: WhereClause[] = [];
    
    // Pattern 1: .where("field", "op", value) - handles various quote types and operators
    const standardPattern = /\.where\(\s*['"]([\w.]+)['"]\s*,\s*['"]([<>=!\w\-]+)['"]\s*,\s*[^)]+\)/g;
    let match;
    while ((match = standardPattern.exec(queryText)) !== null) {
        if (match[1] && match[2]) {
            whereClauses.push({
                field: match[1].trim(),
                operator: normalizeOperator(match[2].trim())
            });
        }
    }
    
    // Pattern 2: .where(filter=FieldFilter("field", "op", value))
    const fieldFilterPattern = /\.where\(\s*filter\s*=\s*FieldFilter\(\s*['"]([\w.]+)['"]\s*,\s*['"]([<>=!\w\-]+)['"]\s*,\s*[^)]+\)\s*\)/g;
    while ((match = fieldFilterPattern.exec(queryText)) !== null) {
        if (match[1] && match[2]) {
            whereClauses.push({
                field: match[1].trim(),
                operator: normalizeOperator(match[2].trim())
            });
        }
    }
    
    // Pattern 3: Handle simplified FieldFilter patterns that may be split across normalization
    const simpleFieldFilterPattern = /FieldFilter\(\s*['"]([\w.]+)['"]\s*,\s*['"]([<>=!\w\-]+)['"]\s*,\s*[^)]+\)/g;
    let simpleMatch: RegExpExecArray | null;
    while ((simpleMatch = simpleFieldFilterPattern.exec(queryText)) !== null) {
        if (simpleMatch && simpleMatch[1] && simpleMatch[2]) {
            // Avoid duplicates
            const exists = whereClauses.some(clause => clause.field === simpleMatch![1].trim() && clause.operator === normalizeOperator(simpleMatch![2].trim()));
            if (!exists) {
                whereClauses.push({
                    field: simpleMatch[1].trim(),
                    operator: normalizeOperator(simpleMatch[2].trim())
                });
            }
        }
    }
    
    // Pattern 3: .where(field, op, value) without quotes (variables)
    const variablePattern = /\.where\(\s*(\w+)\s*,\s*['"]([<>=!\w\-]+)['"]\s*,\s*[^)]+\)/g;
    while ((match = variablePattern.exec(queryText)) !== null) {
        if (match[1] && match[2]) {
            // For variables, we'll use the variable name as the field name
            whereClauses.push({
                field: match[1].trim(),
                operator: normalizeOperator(match[2].trim())
            });
        }
    }
    
    return whereClauses;
}

/**
 * Normalizes operator strings to standard Firestore operators.
 */
function normalizeOperator(op: string): string {
    const normalized = op.toLowerCase().trim();
    
    // Map common variations to standard operators
    const operatorMap: { [key: string]: string } = {
        'eq': '==',
        'equal': '==',
        'equals': '==',
        'gt': '>',
        'greater': '>',
        'gte': '>=',
        'ge': '>=',
        'lt': '<',
        'less': '<',
        'lte': '<=',
        'le': '<=',
        'ne': '!=',
        'neq': '!=',
        'not_equal': '!=',
        'contains': 'array-contains',
        'array_contains': 'array-contains',
        'array-contains-any': 'array-contains-any',
        'in': 'in',
        'not-in': 'not-in'
    };
    
    return operatorMap[normalized] || op;
}

/**
 * Parses order by clauses from query text with enhanced pattern matching.
 */
function parseOrderByClauses(queryText: string): OrderByClause[] {
    const orderByClauses: OrderByClause[] = [];
    
    // Pattern 1: .order_by("field", direction=Query.DESCENDING)
    const quotedPattern = /\.order_by\(\s*['"]([\w.]+)['"](?:\s*,\s*direction\s*=\s*(?:Query\.|firestore\.Query\.)?(ASCENDING|DESCENDING))?\s*\)/g;
    let match;
    while ((match = quotedPattern.exec(queryText)) !== null) {
        if (match[1]) {
            orderByClauses.push({
                field: match[1].trim(),
                direction: normalizeDirection(match[2])
            });
        }
    }
    
    // Pattern 2: .order_by(field_variable, direction=...)
    const variablePattern = /\.order_by\(\s*(\w+)(?:\s*,\s*direction\s*=\s*(?:Query\.|firestore\.Query\.)?(ASCENDING|DESCENDING))?\s*\)/g;
    while ((match = variablePattern.exec(queryText)) !== null) {
        if (match[1]) {
            orderByClauses.push({
                field: match[1].trim(),
                direction: normalizeDirection(match[2])
            });
        }
    }
    
    return orderByClauses;
}

/**
 * Normalizes direction strings to standard Firestore directions.
 */
function normalizeDirection(dir: string | undefined): 'ASCENDING' | 'DESCENDING' {
    if (!dir) { return 'ASCENDING'; }
    
    const normalized = dir.toLowerCase().trim();
    return normalized === 'descending' || normalized === 'desc' ? 'DESCENDING' : 'ASCENDING';
}

/**
 * Determines if a query needs a composite index based on Firestore rules.
 */
function determineIfIndexNeeded(query: ParsedQuery): boolean {
    const { queryScope, whereClauses, orderByClauses } = query;
    
    // Filter out invalid or empty clauses
    const validWhereClauses = whereClauses.filter(c => c.field && c.operator);
    const validOrderByClauses = orderByClauses.filter(c => c.field);
    
    // Collection group queries always need indexes if they have any filters or ordering
    if (queryScope === 'COLLECTION_GROUP' && (validWhereClauses.length > 0 || validOrderByClauses.length > 0)) {
        return true;
    }
    
    // Multiple where clauses need composite index
    if (validWhereClauses.length > 1) {
        return true;
    }
    
    // Find inequality operators
    const inequalityOperators = ['>', '<', '>=', '<=', '!=', 'not-in'];
    const inequalityField = validWhereClauses.find(c => inequalityOperators.includes(c.operator))?.field;
    
    // Single where clause with order by on different field
    if (validWhereClauses.length === 1 && validOrderByClauses.length > 0) {
        return validWhereClauses[0].field !== validOrderByClauses[0].field;
    }
    
    // Inequality filter with order by on different field
    if (inequalityField && validOrderByClauses.length > 0) {
        return inequalityField !== validOrderByClauses[0].field;
    }
    
    // Multiple order by fields require index
    if (validOrderByClauses.length > 1) {
        return true;
    }
    
    // Array-contains-any or in with multiple values might need index
    const complexOperators = ['array-contains-any', 'in', 'not-in'];
    if (validWhereClauses.some(c => complexOperators.includes(c.operator)) && validOrderByClauses.length > 0) {
        return true;
    }
    
    return false;
}

/**
 * Constructs the fields array for an index according to Firestore's rules.
 * Order: Equality filters -> Inequality filter -> Order By fields.
 * @param whereClauses - All where clauses in the query.
 * @param orderByClauses - All order_by clauses in the query.
 * @returns An array of IndexField objects.
 */
function buildIndexFields(whereClauses: WhereClause[], orderByClauses: OrderByClause[]): IndexField[] {
    const fields: IndexField[] = [];
    const addedFields = new Set<string>();
    
    // Filter out invalid clauses
    const validWhereClauses = whereClauses.filter(c => c.field && c.operator);
    const validOrderByClauses = orderByClauses.filter(c => c.field);
    
    // Define operator categories
    const equalityOperators = ['==', 'in', 'array-contains'];
    const inequalityOperators = ['>', '<', '>=', '<=', '!=', 'not-in', 'array-contains-any'];
    
    // Find inequality field
    const inequalityField = validWhereClauses.find(c => inequalityOperators.includes(c.operator))?.field;

    // 1. Add equality filters first (order matters for composite indexes)
    validWhereClauses
        .filter(c => equalityOperators.includes(c.operator))
        .forEach(c => {
            if (!addedFields.has(c.field)) {
                fields.push({ fieldPath: c.field, order: 'ASCENDING' });
                addedFields.add(c.field);
            }
        });

    // 2. Add the inequality filter
    if (inequalityField && !addedFields.has(inequalityField)) {
        const orderByOnInequality = validOrderByClauses.find(o => o.field === inequalityField);
        fields.push({
            fieldPath: inequalityField,
            order: orderByOnInequality ? orderByOnInequality.direction : 'ASCENDING'
        });
        addedFields.add(inequalityField);
    }
    
    // 3. Add remaining order_by fields
    validOrderByClauses.forEach(o => {
        if (!addedFields.has(o.field)) {
            fields.push({ fieldPath: o.field, order: o.direction });
            addedFields.add(o.field);
        }
    });

    return fields;
}


/**
 * Displays all found potential indexes in a new untitled JSON file for the user to review.
 * @param newIndexes An array of potential indexes to suggest.
 */
async function suggestIndexes(newIndexes: FirestoreIndex[]) {
    // This function no longer reads the existing file. It will display all potential
    // indexes found by the parsing logic.
    
    try {
        // Create the content for the new file.
        const suggestionContent = JSON.stringify(
            {
                "indexes": newIndexes,
                "fieldOverrides": []
            }, 
            null, 
            2
        );

        // Open a new untitled document with the suggested JSON.
        const document = await vscode.workspace.openTextDocument({
            content: `// Suggested indexes to add to your firestore.indexes.json file:\n${suggestionContent}`,
            language: 'jsonc', // Use jsonc to allow comments
        });
        
        await vscode.window.showTextDocument(document, { preview: false });
        vscode.window.showInformationMessage(`Found ${newIndexes.length} potential Firestore index(es). Suggestions opened in a new tab.`);

    } catch (error) {
        vscode.window.showErrorMessage(`Error showing index suggestions: ${(error as Error).message}`);
    }
}

// This function is called when your extension is deactivated
export function deactivate() {}
