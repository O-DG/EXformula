declare module 'ssf' {
  const SSF: { format(fmt: string | number, v: unknown, opts?: { date1904?: boolean }): string; is_date(fmt: string): boolean }
  export default SSF
}
