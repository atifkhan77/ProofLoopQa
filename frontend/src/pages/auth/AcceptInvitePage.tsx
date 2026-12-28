import { useEffect, useState, type ReactNode } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { AlertCircle, Loader2 } from 'lucide-react';
import { ROLE_LABELS } from '@/components/settings/roles';
import { useAuth } from '@/contexts/auth-context';
import { acceptInvitation, inspectInvitation, type InvitationPreview } from '@/lib/api/invitations';
import { getApiErrorMessage } from '@/lib/api-error';
import { newPasswordSchema } from '@/lib/password-policy';

// Mirrors apps/api/src/validations/invitation.validation.ts → acceptInvitationSchema.
const formSchema = z
  .object({
    firstName: z.string().trim().min(1, 'First name is required').max(50, 'First name must be at most 50 characters'),
    lastName: z.string().trim().min(1, 'Last name is required').max(50, 'Last name must be at most 50 characters'),
    password: newPasswordSchema,
    confirmPassword: z.string().min(1, 'Please confirm your password'),
  })
  .refine((data) => data.password === data.confirmPassword, { message: 'Passwords do not match', path: ['confirmPassword'] });

type AcceptForm = z.infer<typeof formSchema>;

const FIELDS = [
  { name: 'firstName', label: 'First Name', type: 'text', autoComplete: 'given-name' },
  { name: 'lastName', label: 'Last Name', type: 'text', autoComplete: 'family-name' },
  { name: 'password', label: 'Password', type: 'password', autoComplete: 'new-password' },
  { name: 'confirmPassword', label: 'Confirm Password', type: 'password', autoComplete: 'new-password' },
] as const;

const inputClass =
  'mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary';

function ErrorBox({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex items-center space-x-2 rounded-md border border-red-500/20 bg-red-500/10 p-3 text-red-500">
      <AlertCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="text-sm font-medium">{children}</span>
    </div>
  );
}

function AcceptInviteForm({ token, invitation }: { token: string; invitation: InvitationPreview }) {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<AcceptForm>({ resolver: zodResolver(formSchema) });
  const { errors, isSubmitting } = formState;

  const onSubmit = async ({ firstName, lastName, password }: AcceptForm) => {
    setServerError(null);
    try {
      const session = await acceptInvitation({ token, firstName, lastName, password });
      login(session.token, session.user);
      navigate('/', { replace: true });
    } catch (error) {
      setServerError(getApiErrorMessage(error, 'Your account could not be created. Please try again.'));
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <p className="text-center text-sm text-sidebar-foreground">
        You will join as <strong className="text-foreground">{ROLE_LABELS[invitation.role]}</strong> with{' '}
        <strong className="break-all text-foreground">{invitation.email}</strong>.
      </p>
      {serverError && <ErrorBox>{serverError}</ErrorBox>}
      {/* Lets password managers store the right account name. */}
      <input type="email" autoComplete="username" value={invitation.email} readOnly hidden />
      {FIELDS.map(({ name, label, type, autoComplete }) => (
        <div key={name}>
          <label htmlFor={`invite-${name}`} className="block text-sm font-medium text-foreground">
            {label}
          </label>
          <input
            id={`invite-${name}`}
            {...register(name)}
            type={type}
            autoComplete={autoComplete}
            aria-invalid={!!errors[name]}
            aria-describedby={errors[name] ? `invite-${name}-error` : undefined}
            className={inputClass}
          />
          {errors[name] && (
            <p id={`invite-${name}-error`} className="mt-1 text-xs text-red-500">
              {errors[name].message}
            </p>
          )}
        </div>
      ))}
      <button
        type="submit"
        disabled={isSubmitting}
        className="flex w-full justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:opacity-50"
      >
        {isSubmitting ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Creating account" /> : 'Join organization'}
      </button>
    </form>
  );
}

export default function AcceptInvitePage() {
  const { user, logout } = useAuth();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const [invitation, setInvitation] = useState<InvitationPreview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let isCurrent = true;
    inspectInvitation(token).then(
      (preview) => isCurrent && setInvitation(preview),
      (error: unknown) => isCurrent && setLoadError(getApiErrorMessage(error, 'The invitation could not be checked. Please try again.')),
    );
    return () => {
      isCurrent = false;
    };
  }, [token]);

  const error = token ? loadError : 'This invitation link is incomplete.';

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-md space-y-6 rounded-xl border border-border bg-sidebar p-8 shadow-sm">
        <h1 className="text-center text-2xl font-bold tracking-tight text-foreground">
          {invitation ? `Join ${invitation.organizationName}` : 'Invitation'}
        </h1>
        {error && (
          <>
            <ErrorBox>{error}</ErrorBox>
            <p className="text-center text-sm text-sidebar-foreground">Ask your administrator for a new link.</p>
          </>
        )}
        {!error && !invitation && (
          <div role="status" aria-label="Checking invitation" className="flex justify-center py-8">
            <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
          </div>
        )}
        {invitation && user && (
          <div className="space-y-4 text-center text-sm text-sidebar-foreground">
            <p>
              You are signed in as <strong className="break-all text-foreground">{user.email}</strong>. This invitation creates a
              separate account for <strong className="break-all text-foreground">{invitation.email}</strong>.
            </p>
            <button
              type="button"
              onClick={logout}
              className="flex w-full justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground shadow-sm hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Sign out and continue
            </button>
          </div>
        )}
        {invitation && !user && <AcceptInviteForm token={token} invitation={invitation} />}
        <p className="text-center text-sm text-sidebar-foreground">
          Already have an account?{' '}
          <Link to="/login" className="font-semibold text-primary hover:text-primary/80">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
