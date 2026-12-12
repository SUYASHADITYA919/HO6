
import { parse } from "@babel/parser";

export function analyzeFunctions(code, filePath = "") {
  try {
    const ast = parse(code, {
      sourceType: "unambiguous",
      plugins: [
        "jsx",
        "typescript",
        "decorators-legacy",
        "classProperties",
        "objectRestSpread"
      ],
      errorRecovery: true
    });

    const functions = [];
    const calls = [];

    function getFunctionName(node, parent) {
      if (node.id?.name) return node.id.name;

      if (
        parent?.type === "VariableDeclarator" &&
        parent.id?.name
      ) {
        return parent.id.name;
      }

      if (
        parent?.type === "ObjectProperty"
      ) {
        return parent.key?.name || "anonymous";
      }

      if (
        parent?.type === "AssignmentExpression" &&
        parent.left?.type === "Identifier"
      ) {
        return parent.left.name;
      }

      if (
        node.type === "ClassMethod" ||
        node.type === "ObjectMethod"
      ) {
        return node.key?.name || "anonymous";
      }

      return "anonymous";
    }

    function getCallName(node) {
      if (node.type === "Identifier") {
        return node.name;
      }

      if (node.type === "MemberExpression") {
        const object = getCallName(node.object);

        const property = node.computed
          ? getCallName(node.property)
          : node.property.name;

        return `${object}.${property}`;
      }

      return "unknown";
    }

    function walk(node, parent = null, currentFunction = null) {
      if (!node || typeof node !== "object") return;

      const functionTypes = [
        "FunctionDeclaration",
        "FunctionExpression",
        "ArrowFunctionExpression",
        "ObjectMethod",
        "ClassMethod"
      ];

      let activeFunction = currentFunction;

      // Detect function definitions
      if (functionTypes.includes(node.type)) {
        const functionName = getFunctionName(node, parent);

        const functionInfo = {
          id: `${filePath}:${node.start}`,
          name: functionName,
          type: node.type,
          file: filePath,
          startLine: node.loc?.start.line || null,
          endLine: node.loc?.end.line || null,
          start: node.start,
          end: node.end
        };

        functions.push(functionInfo);

        activeFunction = functionInfo;
      }

      // Detect function calls
      if (node.type === "CallExpression") {
        calls.push({
          name: getCallName(node.callee),

          callerName: activeFunction
            ? activeFunction.name
            : "Global / Module Scope",

          callerId: activeFunction
            ? activeFunction.id
            : null,

          file: filePath,
          line: node.loc?.start.line || null,
          start: node.start
        });
      }

      // Continue traversing the syntax tree
      Object.keys(node).forEach((key) => {
        if (
          key === "loc" ||
          key === "start" ||
          key === "end" ||
          key === "extra"
        ) {
          return;
        }

        const value = node[key];

        if (Array.isArray(value)) {
          value.forEach((child) => {
            walk(child, node, activeFunction);
          });
        } else if (value && typeof value === "object") {
          walk(value, node, activeFunction);
        }
      });
    }

    walk(ast);

    // Match calls to function definitions in the same file
    const functionLookup = new Map();

    functions.forEach((fn) => {
      if (!functionLookup.has(fn.name)) {
        functionLookup.set(fn.name, fn);
      }
    });

    const functionEdges = [];

    calls.forEach((call) => {
      const target = functionLookup.get(call.name);

      if (!target || !call.callerId) return;

      functionEdges.push({
        id: `${call.callerId}->${target.id}:${call.start}`,
        source: call.callerId,
        target: target.id,
        caller: call.callerName,
        callee: target.name,
        file: filePath,
        line: call.line
      });
    });

    return {
      success: true,
      file: filePath,
      functions,
      calls,
      functionEdges,
      error: null
    };

  } catch (error) {
    return {
      success: false,
      file: filePath,
      functions: [],
      calls: [],
      functionEdges: [],
      error: error.message
    };
  }
}
