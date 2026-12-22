export function receipt(tx) {
  return {
    ok: tx.ok, error: tx.error, sender: tx.sender, height: tx.block.height,
    message: tx.msg, funds: tx.funds, events: tx.events,
    writes: tx.trace.flatMap(step => step.diff),
  };
}

export function summarize(frames, scenario) {
  return frames.map(({ tx, values }, i) => ({
    ...receipt(tx), values, label: scenario.steps[i].label,
  }));
}
