/**
 * How long after signup the dashboard still greets an account as new. Account
 * age stands in for "first session" (#412): a session outlives a visit by
 * days, so its own age can't tell a return visit from the signup one. A day
 * is deliberately generous, since the plain greeting is never wrong and
 * "Welcome back" to someone who has just arrived is.
 */
export const NEW_ACCOUNT_WINDOW_MS = 24 * 60 * 60 * 1000;

interface GreetedUser {
    name?: string | null;
    createdAt: Date;
}

/**
 * The dashboard heading. Without a user (the session is still loading) it
 * stays on the plain greeting, so a new account never flashes "Welcome back".
 */
export function getDashboardGreeting(
    user: GreetedUser | undefined,
    now: Date = new Date()
): string {
    if (!user) return 'Welcome';
    const isNewAccount =
        now.getTime() - user.createdAt.getTime() < NEW_ACCOUNT_WINDOW_MS;
    const greeting = isNewAccount ? 'Welcome' : 'Welcome back';
    return user.name ? `${greeting}, ${user.name}` : greeting;
}
