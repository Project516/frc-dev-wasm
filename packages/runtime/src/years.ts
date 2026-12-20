/** WPILib seasons the site serves, oldest first. Each has its own `runtime/<year>/` folder and runs on java-web (Java 25). */
export const WPILIB_YEARS: readonly string[] = ['2027'];

export function assertSupportedYear(year: string): void {
  if (!WPILIB_YEARS.includes(year)) {
    throw new Error(`WPILib ${year} projects are not supported. This site supports WPILib ${WPILIB_YEARS.join(', ')}.`);
  }
}

/** The season for a new project, and for anything that runs without a robot project open. */
export const DEFAULT_YEAR = '2027';

/** Maven group prefix of WPILib's own libraries, by season. A dependency in it is never downloaded. */
export const WPILIB_GROUP: Record<string, string> = { '2027': 'org.wpilib' };
