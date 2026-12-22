(comment) @comment
(string) @string
(number) @number
(boolean) @boolean
"None" @constant.builtin
(context) @variable.builtin
(variant) @function
(type_variable) @type
((identifier) @type (#match? @type "^[A-Z]"))
((identifier) @constant (#match? @constant "^[A-Z][A-Z_0-9]+$"))

(contract name: (identifier) @type)
(interface name: (identifier) @type)
(handler name: ["#instantiate" "migrate"] @function)
(handler name: (identifier) @function)
(reply_handler name: (identifier) @function)
(function name: (identifier) @function)
(parameter name: (identifier) @variable.parameter)
(state_field name: (identifier) @property)
(field name: (identifier) @property)
(member_expression member: (identifier) @property)
(call function: (identifier) @function.call)
(call function: (member_expression member: (identifier) @function.method.call))
(annotation (identifier) @attribute)
(escaped_identifier) @variable

["contract" "interface" "extends" "implements" "impl" "import" "as" "from" "export"
 "struct" "enum" "unit" "tuple" "type" "state" "event" "error" "query" "exec"
 "fn" "reply" "on" "let" "const" "mut" "if" "else" "try" "catch" "for" "return"] @keyword
["send" "query!" "exec!" "delegate_exec!" "instantiate!" "emit" "emit!"] @keyword.function
"fail!" @keyword.exception
["and" "or" "not" "is" "in" "??" "?" "!" "=" "==" "!=" "*" "**" "/" "+" "-" "%"
 ">" "<" ">=" "<=" "+=" "-=" "*=" "/=" "%=" "->" "=>" "|"] @operator
["." "," ":" "::" ";"] @punctuation.delimiter
["(" ")" "{" "}" "#{" "[" "]"] @punctuation.bracket
