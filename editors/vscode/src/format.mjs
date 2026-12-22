import { format as formatSource } from '../../../packages/fmt/index'

// While typing, ANTLR may need to recover from an unfinished statement.
export function format(text, options) {
  try {
    return formatSource(text, { ...options, finalNewline: false })
  } catch {
    return text
  }
}
