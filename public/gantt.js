export function dependencyRoute(source, target, elbow) {
  const { end, y: from } = source;
  const { start, y: to } = target;
  const bend = (end + start) / 2;
  if (start - end >= elbow * 2) {
    return [[end, from], [bend, from], [bend, to], [start, to]];
  }
  const approach = to + (from < to ? -2 : 2) * elbow;
  return [[end, from], [end + elbow, from], [end + elbow, approach], [start - elbow, approach], [start - elbow, to], [start, to]];
}
