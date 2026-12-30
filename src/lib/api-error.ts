export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** The box with the problem, for example "lines.0.qty". The screen marks it red. */
    public field?: string,
  ) {
    super(message);
  }
}
