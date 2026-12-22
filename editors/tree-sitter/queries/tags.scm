(contract name: (identifier) @name) @definition.class
(interface name: (identifier) @name) @definition.interface
(struct name: (identifier) @name) @definition.class
(enum name: (identifier) @name) @definition.class
(function name: (identifier) @name) @definition.function
(handler name: _ @name) @definition.method
(reply_handler name: (identifier) @name) @definition.method
(state_field name: (identifier) @name) @definition.field
(call function: (identifier) @name) @reference.call
(call function: (member_expression member: (_) @name)) @reference.call
