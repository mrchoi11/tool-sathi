/**
 * Server-Side Admin Authentication Client
 * All password verification, OTP generation, and credential updates are executed
 * strictly on the backend (/api/admin-auth.php). Zero secrets or hashes live in client JS.
 */

const AUTH_API = '/api/admin-auth.php';
const SESSION_TOKEN_KEY = 'protoolbox_admin_token';

async function postAuth(action: string, payload: Record<string, any>, token?: string): Promise<any> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const authToken = token || (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(SESSION_TOKEN_KEY) : null);
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }
  const res = await fetch(`${AUTH_API}?action=${encodeURIComponent(action)}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ action, ...payload }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Authentication error (HTTP ${res.status})`);
  }
  return data;
}

export async function verifyAdminLogin(
  usernameOrEmail: string,
  passwordInput: string
): Promise<{ success: boolean; error?: string }> {
  if (!usernameOrEmail.trim() || !passwordInput) {
    return { success: false, error: 'Username/email and password are required.' };
  }
  try {
    const data = await postAuth('login', {
      username: usernameOrEmail.trim(),
      password: passwordInput,
    });
    if (data?.success && data?.token && typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(SESSION_TOKEN_KEY, data.token);
      localStorage.removeItem('protoolbox_custom_admin_pass');
    }
    return { success: Boolean(data?.success) };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Invalid username/email or password.' };
  }
}

export async function updateAdminPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ success: boolean; error?: string }> {
  if (newPassword.length < 6) {
    return { success: false, error: 'New password must be at least 6 characters long.' };
  }
  try {
    const data = await postAuth('change_password', {
      current_password: currentPassword,
      new_password: newPassword,
    });
    return { success: Boolean(data?.success) };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to update password.' };
  }
}

export async function requestAdminPasswordReset(
  emailInput: string
): Promise<{ success: boolean; message: string }> {
  try {
    const data = await postAuth('send_otp', { email: emailInput.trim() });
    return {
      success: Boolean(data?.success),
      message: data?.message || 'Verification code sent to your registered administrator email.',
    };
  } catch (err: any) {
    return {
      success: false,
      message: err?.message || 'Could not dispatch verification code.',
    };
  }
}

export async function verifyAdminPasswordResetOtp(
  otpInput: string,
  emailInput = ''
): Promise<{ success: boolean; resetToken?: string; error?: string }> {
  const cleanOtp = otpInput.trim();
  if (cleanOtp.length !== 6) {
    return { success: false, error: 'Please enter the complete 6-digit code.' };
  }
  try {
    const data = await postAuth('verify_otp', {
      email: emailInput.trim(),
      otp: cleanOtp,
    });
    return {
      success: Boolean(data?.success),
      resetToken: data?.reset_token,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Invalid or expired verification code.' };
  }
}

export async function completeAdminPasswordReset(
  resetToken: string,
  newPasswordInput: string
): Promise<{ success: boolean; error?: string }> {
  if (newPasswordInput.length < 6) {
    return { success: false, error: 'Password must be at least 6 characters long.' };
  }
  try {
    const data = await postAuth('reset_password', {
      reset_token: resetToken,
      new_password: newPasswordInput,
    });
    return { success: Boolean(data?.success) };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to reset password.' };
  }
}
