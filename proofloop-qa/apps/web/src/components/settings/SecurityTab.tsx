import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Loader2, LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useAuth } from '@/contexts/auth-context';
import { changePassword, signOutEverywhere } from '@/lib/api/auth';
import { getApiErrorMessage } from '@/lib/api-error';
import { newPasswordSchema } from '@/lib/password-policy';
import { ErrorAlert, SectionHeader, SuccessNote } from './SettingsParts';
import { cardClass, inputClass, labelClass } from './styles';

const formSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: newPasswordSchema,
    confirmPassword: z.string().min(1, 'Please confirm your password'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, { message: 'Passwords do not match', path: ['confirmPassword'] });

type PasswordForm = z.infer<typeof formSchema>;

const FIELDS = [
  { name: 'currentPassword', label: 'Current password', autoComplete: 'current-password' },
  { name: 'newPassword', label: 'New password', autoComplete: 'new-password' },
  { name: 'confirmPassword', label: 'Confirm password', autoComplete: 'new-password' },
] as const;

function ChangePasswordForm() {
  const { login } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const { register, handleSubmit, reset, formState } = useForm<PasswordForm>({ resolver: zodResolver(formSchema) });
  const { errors, isSubmitting } = formState;

  const onSubmit = async ({ currentPassword, newPassword }: PasswordForm) => {
    setError(null);
    setSuccess(null);
    try {
      const session = await changePassword({ currentPassword, newPassword });
      login(session.token, session.user);
      reset();
      setSuccess('Password changed. All your other sessions were signed out.');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Failed to change the password'));
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className={`${cardClass} max-w-xl space-y-4`} noValidate>
      <SectionHeader title="Change password">
        At least 8 characters; common passwords and your email address are not accepted.
      </SectionHeader>
      <ErrorAlert message={error} />
      <SuccessNote message={success} />
      {FIELDS.map(({ name, label, autoComplete }) => (
        <div key={name}>
          <label htmlFor={`security-${name}`} className={labelClass}>
            {label}
          </label>
          <input
            id={`security-${name}`}
            {...register(name)}
            type="password"
            autoComplete={autoComplete}
            aria-invalid={!!errors[name]}
            aria-describedby={errors[name] ? `security-${name}-error` : undefined}
            className={inputClass}
          />
          {errors[name] && (
            <p id={`security-${name}-error`} className="mt-1 text-xs text-red-500">
              {errors[name].message}
            </p>
          )}
        </div>
      ))}
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting && <Loader2 className="animate-spin" aria-hidden="true" />}
        Change password
      </Button>
    </form>
  );
}

export function SecurityTab() {
  const { logout } = useAuth();
  const [isConfirming, setIsConfirming] = useState(false);

  return (
    <div className="space-y-6">
      <ChangePasswordForm />
      <div className={`${cardClass} max-w-xl space-y-4`}>
        <SectionHeader title="Sign out everywhere">
          Ends every session of your account, including this one. API tokens keep working; revoke them in the API tokens tab.
        </SectionHeader>
        <Button variant="outline" onClick={() => setIsConfirming(true)}>
          <LogOut aria-hidden="true" />
          Sign out everywhere
        </Button>
      </div>
      <ConfirmDialog
        open={isConfirming}
        title="Sign out everywhere?"
        description="You will have to sign in again on every device, including this one."
        confirmLabel="Sign out"
        onConfirm={async () => {
          await signOutEverywhere();
          logout();
        }}
        onClose={() => setIsConfirming(false)}
      />
    </div>
  );
}
