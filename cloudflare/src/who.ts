/**
 * The signed-in person, as sign-in hands them to camp records. Sign-in checks who they are and that
 * their role allows it, before anything here runs; records only keep who saved a week.
 */
export interface Who {
  readonly email: string;
  readonly role: "admin" | "scheduler";
}
