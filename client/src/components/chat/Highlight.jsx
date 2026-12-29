export function Highlight({ text, term }) {
  const pieces = [];
  const value = text.toLowerCase();
  const keyword = term.toLowerCase();
  if (!keyword) return text;
  let start = 0;
  let index;
  while ((index = value.indexOf(keyword, start)) >= 0) {
    pieces.push(text.slice(start, index));
    start = index + keyword.length;
    pieces.push(<mark key={index}>{text.slice(index, start)}</mark>);
  }
  return <>{pieces}{text.slice(start)}</>;
}
