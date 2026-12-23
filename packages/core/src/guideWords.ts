export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const appCount = (n: number) => (n === 1 ? "1 app starts" : `${n} apps start`);
