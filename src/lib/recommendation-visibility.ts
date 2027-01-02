/** UI scope only: never substitute another author's recommendations for an empty personal list. */
export function ownRecommendations<T extends { created_by: string }>(
  recos: readonly T[],
  userId: string | null | undefined,
): T[] {
  return userId ? recos.filter((r) => r.created_by === userId) : [];
}
