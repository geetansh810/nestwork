/** `claude-haiku-5-5` and `haiku` are both haiku. */
export function modelAlias(model: string): string {
  const known = ["haiku", "sonnet", "opus", "fable"].find((m) => model.toLowerCase().includes(m));
  return known ?? model;
}
