// The complete, bounded list of open pull requests against main; a partial list is refused.
export async function openPullNumbers(client) {
  const numbers = new Set();
  const cursors = new Set();
  let cursor = null;
  for (let page = 0; page < 100; page++) {
    const data = await client.graphql(
      `query($cursor:String) { repository(owner:"interdomestik",name:"interdomestik") {
        pullRequests(first:100,after:$cursor,states:OPEN,baseRefName:"main") {
          nodes { number } pageInfo { hasNextPage endCursor }
        }
      } }`,
      { cursor }
    );
    const pulls = data?.repository?.pullRequests;
    if (
      !Array.isArray(pulls?.nodes) ||
      pulls.nodes.length > 100 ||
      typeof pulls.pageInfo?.hasNextPage !== 'boolean'
    )
      throw new Error('refresh inventory malformed');
    for (const item of pulls.nodes) {
      if (!Number.isSafeInteger(item?.number) || item.number < 1 || numbers.has(item.number))
        throw new Error('refresh inventory PR identity invalid or repeated');
      numbers.add(item.number);
    }
    if (!pulls.pageInfo.hasNextPage) return [...numbers];
    cursor = pulls.pageInfo.endCursor;
    if (typeof cursor !== 'string' || !cursor || cursors.has(cursor))
      throw new Error('refresh inventory cursor missing or repeated');
    cursors.add(cursor);
  }
  throw new Error('refresh inventory bound exceeded; action required');
}
