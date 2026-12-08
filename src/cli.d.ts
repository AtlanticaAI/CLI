/**
 * Run the Atlantica CLI with the provided argv array (excluding node and script path).
 * Returns the process exit code (0 on success, non-zero on error).
 */
export declare function runCli(rawArgs: string[]): Promise<number>;
