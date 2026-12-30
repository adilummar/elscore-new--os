'use client';

import * as React from 'react';
import { login } from '@/lib/api/auth';
import { plainError } from '@/lib/errors/plain-error';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { Eye, EyeOff } from 'lucide-react';

/** Only the email is kept on the device. The password is saved by the browser's own password manager, never by the app. */
const REMEMBER_KEY = 'elscore.rememberedEmail';

/**
 * Ask the browser to offer "Save password?" (Chromium browsers). Other browsers offer it on their own from the
 * form's autocomplete attributes. Never fails the sign-in.
 */
async function offerToSavePassword(email: string, password: string) {
  try {
    const PasswordCred = (window as any).PasswordCredential;
    if (!PasswordCred || !navigator.credentials?.store) return;
    await navigator.credentials.store(new PasswordCred({ id: email, password, name: email }));
  } catch {
    // The person declined or the browser does not support it: nothing to do.
  }
}

export default function LoginPage() {
  const [isLoading, setIsLoading] = React.useState(false);
  const [error, setError] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [remember, setRemember] = React.useState(false);
  const [showPassword, setShowPassword] = React.useState(false);

  // Fill in the email remembered on this device.
  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(REMEMBER_KEY);
      if (saved) {
        setEmail(saved);
        setRemember(true);
      }
    } catch {
      // Storage blocked: the person types the email.
    }
  }, []);

  // Set by the middleware when it ended an existing session.
  React.useEffect(() => {
    const notice = new URLSearchParams(window.location.search).get('notice');
    if (notice === 'account-inactive') setError('Your account is not active. Please contact HR.');
    if (notice === 'signed-out') setError('You were signed out. Please sign in again.');
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setIsLoading(true);
    setError('');

    const formData = new FormData(e.currentTarget);
    const emailValue = String(formData.get('email') ?? '').trim();
    const password = String(formData.get('password') ?? '');

    try {
      const result = await login({ email: emailValue, password });
      // The action gives nothing back when the request was cut short (for example the page was out of date).
      if (!result) {
        setError('Sign-in did not complete. Please try again.');
        return;
      }
      if (result.error) {
        setError(result.error);
        return;
      }
      try {
        if (remember) window.localStorage.setItem(REMEMBER_KEY, emailValue);
        else window.localStorage.removeItem(REMEMBER_KEY);
      } catch {
        // Storage blocked: nothing is remembered.
      }
      await offerToSavePassword(emailValue, password);
      // Hard navigation so the browser sends the newly set HttpOnly cookies
      if (result.mustChangePassword) {
        window.location.href = '/setup-password';
      } else {
        window.location.href = '/dashboard';
      }
    } catch (err: any) {
      setError(plainError(err, 'Could not sign in.'));
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
      <Card className="w-full max-w-md shadow-floating">
        <CardHeader className="text-center pb-8 pt-8">
          <div className="w-12 h-12 bg-brand-600 rounded-lg mx-auto mb-4 flex items-center justify-center">
            <span className="text-white font-bold text-xl">EL</span>
          </div>
          <CardTitle className="text-2xl font-bold text-slate-900">Sign in to OS</CardTitle>
          <p className="text-slate-500 mt-2 text-sm">Learn · Grow · Succeed</p>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4" method="post" autoComplete="on">
            {error && (
              <div className="p-3 rounded bg-red-50 border border-red-200 text-red-700 text-sm" role="alert">
                {error}
              </div>
            )}
            <div className="space-y-2">
              <label htmlFor="email" className="text-sm font-medium text-slate-700">Email address</label>
              <Input id="email" name="email" type="email" autoComplete="username" required placeholder="you@elscore.internal" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="space-y-2">
              <label htmlFor="password" className="text-sm font-medium text-slate-700">Password</label>
              <div className="relative">
                <Input id="password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" required className="pr-11" />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-md text-slate-500 hover:text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  aria-pressed={showPassword}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </button>
              </div>
            </div>
            <label htmlFor="remember" className="flex cursor-pointer items-start gap-2.5 text-sm text-slate-700">
              <input
                id="remember"
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-2 focus:ring-brand-500"
              />
              <span>
                Remember me
                <span className="block text-xs text-slate-500">Keeps your email on this device. Your browser will offer to save the password.</span>
              </span>
            </label>
            <Button type="submit" className="w-full mt-6" isLoading={isLoading}>
              Sign In
            </Button>
          </form>
          
          <div className="mt-8 border-t border-slate-100 pt-6">
            {process.env.NEXT_PUBLIC_APP_ENV === 'staging' && (
              <>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3 text-center">Quick Login (Testing)</p>
                <div className="flex flex-wrap gap-2 justify-center">
              {[
                { label: 'Admin/CEO', email: 'admin@elscore.internal', pass: 'Admin@123!' },
                { label: 'UAT Sales A', email: 'uat_sca@elscore.test', pass: 'Test@1234!' },
                { label: 'UAT Sales B', email: 'uat_scb@elscore.test', pass: 'Test@1234!' },
                { label: 'UAT Sales Head', email: 'uat_sh@elscore.test', pass: 'Test@1234!' },
                { label: 'Fin. Counsellor', email: 'counsellor-finance-conc@elscore.internal', pass: 'Test@1234!' },
              ].map((acc) => (
                <button
                  key={acc.label}
                  type="button"
                  className="px-3 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs rounded-full transition-colors border border-slate-200"
                  onClick={() => {
                    const form = document.querySelector('form');
                    if (form) {
                      const emailInput = form.elements.namedItem('email') as HTMLInputElement;
                      const passInput = form.elements.namedItem('password') as HTMLInputElement;
                      
                      const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')?.set;
                      
                      if (nativeInputValueSetter) {
                        nativeInputValueSetter.call(emailInput, acc.email);
                        emailInput.dispatchEvent(new Event('input', { bubbles: true }));
                        
                        nativeInputValueSetter.call(passInput, acc.pass);
                        passInput.dispatchEvent(new Event('input', { bubbles: true }));
                      } else {
                        emailInput.value = acc.email;
                        passInput.value = acc.pass;
                      }
                    }
                  }}
                >
                  {acc.label}
                </button>
              ))}
            </div>
              </>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}