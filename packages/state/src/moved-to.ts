export function movedTo<Row>(rows: readonly Row[], from: number, to: number) {
  const moved = rows.filter((_, index) => index !== from);
  moved.splice(to, 0, ...rows.slice(from, from + 1));
  return moved;
}
