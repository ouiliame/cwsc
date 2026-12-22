// The compiler grammar in ../../grammar is the language reference.
// Commas separate parameter lists, but state fields have optional semicolons.
const list = (rule) => seq(rule, repeat(seq(',', rule)))
const csv = (rule) => optional(seq(list(rule), optional(',')))
const name = ($) => field('name', $.identifier)
const result = ($) => optional(seq('->', field('result', $._type)))
const body = ($) => field('body', $.block)
const binary = [
  [1, 'or'],
  [2, 'and'],
  [3, '==', '!='],
  [5, 'in', seq('not', 'in')],
  [6, '??'],
  [8, '<', '>', '<=', '>='],
  [9, '+', '-'],
  [10, '*', '/', '%'],
  [11, '**'],
]

module.exports = grammar({
  name: 'cwscript',
  word: ($) => $.identifier,
  extras: ($) => [/\s/, $.comment],
  conflicts: ($) => [
    [$.group, $.arguments],
    [$.type_arguments, $.tuple_expression],
    [$._id, $.struct_expression],
    [$._id, $._type],
    [$._expression, $.struct_expression],
  ],
  rules: {
    source_file: ($) =>
      repeat(seq(choice($.import_statement, $.export_statement, $._declaration), optional(';'))),
    comment: (_) => token(choice(seq('//', /[^\n]*/), seq('/*', /[^*]*\*+([^/*][^*]*\*+)*/, '/'))),
    identifier: (_) => /[a-zA-Z_]\w*/,
    escaped_identifier: (_) => /`[^`]+`/,
    context: (_) => /\$\w*/,
    variant: (_) => /#[a-zA-Z_]\w*/,
    type_variable: (_) => /%[a-zA-Z_]\w*/,
    _id: ($) => choice($.identifier, $.escaped_identifier, $.variant, $.context),
    string: (_) => token(choice(/f?"([^"\\\r\n]|\\.)*"/, /'([^'\\\r\n]|\\.)*'/)),
    number: (_) => /[0-9](_?[0-9])*(\.[0-9](_?[0-9])*)?/,
    boolean: (_) => choice('true', 'false'),

    import_statement: ($) => seq('import', $.bindings, 'from', field('source', $.string)),
    export_statement: ($) => seq('export', $.fields),
    bindings: ($) => seq('{', csv($.binding), '}'),
    binding: ($) => seq(name($), optional(seq('as', field('alias', $.identifier)))),
    _pattern: ($) => choice($._id, $.bindings, $.tuple_pattern),
    tuple_pattern: ($) => seq('[', csv($._id), ']'),

    _declaration: ($) =>
      choice(
        seq(
          optional('export'),
          choice(
            $.contract,
            $.interface,
            $.struct,
            $.tuple,
            $.unit,
            $.enum,
            $.type_alias,
            $.function,
            $.error_declaration,
            $.event,
            $.constant
          )
        ),
        $.impl,
        $.state,
        $.handler,
        $.reply_handler
      ),
    contract: ($) =>
      seq(
        'contract',
        name($),
        optional(seq('extends', field('parent', $._type))),
        optional(seq('implements', list($._type))),
        $.declarations
      ),
    interface: ($) =>
      seq('interface', name($), optional(seq('extends', list($._type))), $.declarations),
    impl: ($) => seq('impl', name($), $.type_parameters, $.declarations),
    declarations: ($) =>
      seq('{', repeat(seq(repeat($.annotation), $._declaration, optional(';'))), '}'),
    state: ($) => seq('state', '{', repeat(seq($.state_field, optional(';'))), '}'),
    state_field: ($) =>
      seq(name($), optional(seq('[', field('key', $._type), ']')), ':', field('type', $._type)),
    struct: ($) =>
      seq('struct', optional(name($)), optional($.type_parameters), choice($.parameters, $.record)),
    tuple: ($) => seq('tuple', name($), optional($.type_parameters), '(', $.type_arguments, ')'),
    unit: ($) => seq('unit', optional($.type_parameters), name($)),
    enum: ($) => seq('enum', name($), optional($.type_parameters), '{', csv($.enum_variant), '}'),
    enum_variant: ($) =>
      seq(
        field('name', $._id),
        optional(choice($.record, $.parameters, seq('(', $.type_arguments, ')')))
      ),
    type_alias: ($) => seq('type', name($), optional($.type_parameters), '=', $._type),
    error_declaration: ($) => seq('error', name($), $.parameters),
    event: ($) => seq('event', name($), $.parameters),
    function: ($) =>
      seq(
        'fn',
        name($),
        optional('!'),
        optional($.type_parameters),
        $.parameters,
        result($),
        body($)
      ),
    handler: ($) =>
      seq(
        choice(
          field('name', choice('#instantiate', 'migrate')),
          seq(field('kind', choice('exec', 'query')), field('name', $._id))
        ),
        optional('!'),
        choice($.parameters, $.tuple_parameters),
        result($),
        optional(body($))
      ),
    reply_handler: ($) =>
      seq('reply', '.', field('kind', $.identifier), name($), $.parameters, body($)),
    parameters: ($) => seq('(', csv($.parameter), ')'),
    tuple_parameters: ($) => seq('(', '[', csv($.parameter), ']', ')'),
    record: ($) => seq('{', csv($.parameter), '}'),
    parameter: ($) =>
      seq(
        optional('mut'),
        field('name', $._id),
        optional('?'),
        optional(seq(':', field('type', $._type)))
      ),

    type_parameters: ($) => seq('[', csv($.type_variable), ']'),
    type_arguments: ($) => seq('[', csv($._type), ']'),
    _type: ($) =>
      choice(
        $.identifier,
        $.type_variable,
        $.qualified_type,
        $.generic_type,
        $.optional_type,
        $.tuple_type,
        $.array_type,
        $.map_type,
        $.struct,
        $.tuple,
        $.unit,
        $.enum
      ),
    qualified_type: ($) => prec.left(3, seq($._type, choice('.', '::'), $._id)),
    generic_type: ($) => prec.left(2, seq($._type, $.type_arguments)),
    optional_type: ($) => prec.left(1, seq($._type, '?')),
    tuple_type: ($) => choice(seq('(', list($._type), optional(','), ')'), $.type_arguments),
    array_type: ($) => seq('[', $._type, ';', $.number, ']'),
    map_type: ($) => seq('#{', $._type, '=>', $._type, optional(seq('=', $._expression)), '}'),

    block: ($) => seq('{', repeat(seq(repeat($.annotation), $._statement, optional(';'))), '}'),
    _statement: ($) =>
      choice(
        $.let_statement,
        $.constant,
        $.assignment,
        $.for_statement,
        $.message,
        $.send_statement,
        $._expression
      ),
    annotation: ($) =>
      prec.right(seq('@', $.identifier, repeat(seq('.', $.identifier)), optional($.arguments))),
    let_statement: ($) => seq('let', $._binding_value),
    constant: ($) => seq('const', $._binding_value),
    _binding_value: ($) =>
      seq(
        field('pattern', $._pattern),
        optional(seq(':', $._type)),
        '=',
        field('value', $._expression)
      ),
    assignment: ($) =>
      seq(
        field('left', choice($._id, $.member_expression, $.index_expression)),
        field('operator', choice('=', '+=', '-=', '*=', '/=', '%=')),
        field('right', $._expression)
      ),
    for_statement: ($) => seq('for', $._pattern, 'in', $._expression, body($)),
    message: ($) =>
      seq(choice('exec!', 'delegate_exec!', 'instantiate!', 'emit!', 'emit'), $._expression),
    send_statement: ($) => seq('send', $._expression, optional($.inline_reply)),
    inline_reply: ($) => seq('reply', $.parameters, 'on', $.identifier, body($)),

    _expression: ($) =>
      choice(
        $._id,
        $.number,
        $.boolean,
        $.string,
        'None',
        $.tuple_expression,
        $.map_expression,
        $.struct_expression,
        $.group,
        $.call,
        $.member_expression,
        $.index_expression,
        $.exists_expression,
        $.unary_expression,
        $.binary_expression,
        $.is_expression,
        $.if_expression,
        $.try_expression,
        $.closure,
        $.query_expression,
        $.return_expression,
        $.fail_expression
      ),
    group: ($) => seq('(', $._expression, ')'),
    tuple_expression: ($) => seq('[', csv($._expression), ']'),
    map_expression: ($) => seq('#{', csv($.map_entry), '}'),
    map_entry: ($) => seq($._expression, '=>', $._expression),
    struct_expression: ($) =>
      seq(field('type', choice($.identifier, $.member_expression)), $.fields),
    fields: ($) => seq('{', csv($.field), '}'),
    field: ($) => seq(name($), optional(seq(':', $._expression))),
    member_expression: ($) =>
      prec.left(16, seq(field('object', $._expression), choice('.', '::'), field('member', $._id))),
    index_expression: ($) => prec.left(15, seq($._expression, '[', $._expression, ']')),
    call: ($) =>
      prec.left(
        15,
        seq(
          field('function', $._expression),
          optional('!'),
          optional($.type_arguments),
          $.arguments
        )
      ),
    arguments: ($) =>
      seq('(', csv(seq(optional('mut'), choice($.named_argument, $._expression))), ')'),
    named_argument: ($) => seq(name($), '=', $._expression),
    exists_expression: ($) => prec.left(14, seq($._expression, '?')),
    unary_expression: ($) => prec(13, seq('not', $._expression)),
    binary_expression: ($) =>
      choice(
        ...binary.map(([p, ...ops]) =>
          (p === 11 ? prec.right : prec.left)(
            p,
            seq(
              field('left', $._expression),
              field('operator', ops.length === 1 ? ops[0] : choice(...ops)),
              field('right', $._expression)
            )
          )
        )
      ),
    is_expression: ($) => prec.left(4, seq($._expression, 'is', optional('not'), $._type)),
    if_expression: ($) =>
      prec.right(
        seq(
          'if',
          field('condition', $._expression),
          field('then', choice($.block, $._expression)),
          optional(seq('else', field('else', choice($.block, $._expression))))
        )
      ),
    try_expression: ($) =>
      prec.right(
        seq(
          'try',
          $.block,
          repeat($.catch_clause),
          optional(seq('else', choice($.block, $._expression)))
        )
      ),
    catch_clause: ($) => seq('catch', $._type, $.block),
    closure: ($) =>
      prec.right(
        seq(
          '|',
          csv($.parameter),
          '|',
          optional('!'),
          choice(seq(result($), $.block), $._expression)
        )
      ),
    query_expression: ($) => prec.right(7, seq('query!', $._expression)),
    return_expression: ($) => prec.right(seq('return', $._expression)),
    fail_expression: ($) => prec.right(seq('fail!', $._expression)),
  },
})
