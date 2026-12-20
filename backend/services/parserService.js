const babelParser = require("@babel/parser");
const traverse = require("@babel/traverse").default;

const countExports = (declaration) => {
  if (!declaration) return 0;
  if (declaration.declaration?.type === "VariableDeclaration") {
    return declaration.declaration.declarations.length;
  }
  if (declaration.specifiers?.length) return declaration.specifiers.length;
  return 1;
};

const parseSourceFile = ({ path, source }) => {
  try {
    const ast = babelParser.parse(source, {
      sourceFilename: path,
      sourceType: "unambiguous",
      plugins: ["jsx"],
    });

    const imports = [];
    let exports = 0;
    let functions = 0;

    traverse(ast, {
      ImportDeclaration(nodePath) {
        imports.push(nodePath.node.source.value);
      },
      ExportNamedDeclaration(nodePath) {
        exports += countExports(nodePath.node);
        if (nodePath.node.source) imports.push(nodePath.node.source.value);
      },
      ExportDefaultDeclaration() {
        exports += 1;
      },
      ExportAllDeclaration(nodePath) {
        exports += 1;
        imports.push(nodePath.node.source.value);
      },
      CallExpression(nodePath) {
        const { callee, arguments: args } = nodePath.node;
        if (
          ((callee.type === "Identifier" && callee.name === "require") ||
            callee.type === "Import") &&
          args.length === 1 &&
          args[0].type === "StringLiteral"
        ) {
          imports.push(args[0].value);
        }
      },
      ImportExpression(nodePath) {
        if (nodePath.node.source.type === "StringLiteral") {
          imports.push(nodePath.node.source.value);
        }
      },
      Function() {
        functions += 1;
      },
    });

    const todoCount = (ast.comments || []).reduce((total, comment) => {
      const markers = comment.value.match(/\b(?:TODO|FIXME|HACK)\b/gi);
      return total + (markers ? markers.length : 0);
    }, 0);

    return { imports, exports, functions, todoCount, parseError: null };
  } catch (error) {
    const line = error.loc?.line;
    const column = error.loc?.column;
    const position =
      Number.isInteger(line) && Number.isInteger(column)
        ? ` at line ${line}, column ${column + 1}`
        : "";

    return {
      imports: [],
      exports: 0,
      functions: 0,
      todoCount: 0,
      parseError: `${error.reasonCode || "Syntax error"}${position}`,
    };
  }
};

module.exports = { parseSourceFile };
