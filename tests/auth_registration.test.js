const test = require('node:test');
const assert = require('node:assert/strict');
const Auth = require('../js/auth');

test('Auth.validateRegistrationInput rejects invalid username, email, short password, and mismatch', () => {
  assert.throws(
    () => Auth.validateRegistrationInput({
      nama: 'Budi', username: 'ab', email: 'budi@thn.co.id', password: 'Password123', passwordConfirm: 'Password123'
    }),
    /Username harus 3-30 karakter/
  );

  assert.throws(
    () => Auth.validateRegistrationInput({
      nama: 'Budi', username: 'budi.santoso', email: 'bukan-email', password: 'Password123', passwordConfirm: 'Password123'
    }),
    /Format alamat email tidak valid/
  );

  assert.throws(
    () => Auth.validateRegistrationInput({
      nama: 'Budi', username: 'budi.santoso', email: 'budi@thn.co.id', password: '123', passwordConfirm: '123'
    }),
    /minimal 8 karakter/
  );

  assert.throws(
    () => Auth.validateRegistrationInput({
      nama: 'Budi', username: 'budi.santoso', email: 'budi@thn.co.id', password: 'Password123', passwordConfirm: 'Password999'
    }),
    /Konfirmasi kata sandi tidak cocok/
  );

  const valid = Auth.validateRegistrationInput({
    nama: ' Budi Santoso ',
    username: ' Budi.S ',
    email: 'BUDI@THN.CO.ID',
    password: 'Password123',
    passwordConfirm: 'Password123'
  });
  assert.deepEqual(valid, {
    cleanNama: 'Budi Santoso',
    cleanUsername: 'budi.s',
    cleanEmail: 'budi@thn.co.id'
  });
});

test('Auth grants write access to Admin and Administrator roles only', () => {
  const previousUser = Auth.currentUser;
  try {
    for (const [role, label] of [['Admin', 'Admin'], ['Administrator', 'Administrator'], [' administrator ', 'Administrator']]) {
      Auth.currentUser = { role };
      assert.equal(Auth.isAdmin(), true);
      assert.equal(Auth.isOperator(), true);
      assert.equal(Auth.isViewer(), false);
      assert.equal(Auth.getRoleLabel(), label);
    }

    for (const [role, label] of [['Staff Gudang', 'Staff Gudang'], ['Viewer', 'Viewer']]) {
      Auth.currentUser = { role };
      assert.equal(Auth.isAdmin(), false);
      assert.equal(Auth.isOperator(), false);
      assert.equal(Auth.isViewer(), true);
      assert.equal(Auth.getRoleLabel(), label);
    }
  } finally {
    Auth.currentUser = previousUser;
  }
});

test('Auth.refreshCurrentProfile updates the displayed role and reloads data after a role change', async () => {
  const previous = {
    user: Auth.currentUser,
    db: global.db,
    document: global.document,
    navigation: global.Navigation
  };
  const elements = {};
  const renderedTabs = [];
  let dataReloaded = false;

  global.document = {
    getElementById(id) {
      if (!elements[id]) {
        elements[id] = {
          classList: { add() {}, remove() {} },
          style: {},
          innerText: ""
        };
      }
      return elements[id];
    },
    querySelectorAll() {
      return [];
    }
  };
  global.Navigation = {
    currentTab: 'dashboard',
    renderCurrentTab(tab) {
      renderedTabs.push(tab);
    }
  };
  global.db = {
    client: {
      auth: {
        async getSession() {
          return { data: { session: { user: { id: 'auth-user-1' } } }, error: null };
        }
      },
      from() {
        return {
          select() {
            return {
              eq() {
                return {
                  async maybeSingle() {
                    return {
                      data: {
                        id: 1,
                        auth_user_id: 'auth-user-1',
                        username: 'admin',
                        nama_lengkap: 'Admin Utama',
                        role: 'Admin',
                        is_active: true
                      },
                      error: null
                    };
                  }
                };
              }
            };
          }
        };
      }
    },
    async loadAuthorizedData() {
      dataReloaded = true;
    }
  };
  Auth.currentUser = { id: 1, auth_user_id: 'auth-user-1', username: 'admin', nama: 'Admin Utama', role: 'Viewer' };

  try {
    const profile = await Auth.refreshCurrentProfile();
    assert.equal(profile.role, 'Admin');
    assert.equal(Auth.getRoleLabel(), 'Admin');
    assert.equal(elements['header-user-role'].innerText, 'Admin');
    assert.equal(dataReloaded, true);
    assert.deepEqual(renderedTabs, ['dashboard']);
  } finally {
    Auth.currentUser = previous.user;
    global.db = previous.db;
    global.document = previous.document;
    global.Navigation = previous.navigation;
  }
});

test('Auth.register calls supabase.auth.signUp without passing privilege role in metadata', async () => {
  let capturedPayload = null;
  global.db = {
    client: {
      async rpc(fn) {
        assert.equal(fn, 'check_registration_availability');
        return { data: { username_available: true, email_available: true }, error: null };
      },
      auth: {
        async signUp(payload) {
          capturedPayload = payload;
          return { data: { user: { id: 'u-1' }, session: null }, error: null };
        }
      }
    }
  };

  const res = await Auth.register({
    nama: 'Siti Rahma',
    username: 'siti.rahma',
    email: 'siti@thn.co.id',
    jabatan: 'Staff',
    password: 'Password123!',
    passwordConfirm: 'Password123!'
  });

  assert.equal(res.requiresEmailConfirmation, true);
  assert.equal(capturedPayload.email, 'siti@thn.co.id');
  assert.equal(capturedPayload.options.data.username, 'siti.rahma');
  assert.equal(capturedPayload.options.data.role, undefined, 'Client must never send role on self-registration');
});

test('Auth.register closes the new local session and requires the user to log in', async () => {
  let signOutOptions = null;
  let loadDataCalled = false;
  global.db = {
    client: {
      async rpc() {
        return { data: { username_available: true, email_available: true }, error: null };
      },
      auth: {
        async signUp() {
          return {
            data: { user: { id: 'u-2' }, session: { access_token: 'session-token' } },
            error: null
          };
        },
        async signOut(options) {
          signOutOptions = options;
          return { error: null };
        }
      }
    },
    async loadAuthorizedData() {
      loadDataCalled = true;
    }
  };

  const res = await Auth.register({
    nama: 'Siti Rahma',
    username: 'siti.rahma',
    email: 'siti@thn.co.id',
    password: 'Password123!',
    passwordConfirm: 'Password123!'
  });

  assert.deepEqual(signOutOptions, { scope: 'local' });
  assert.equal(res.requiresLogin, true);
  assert.equal(res.requiresEmailConfirmation, false);
  assert.equal(res.user, null);
  assert.equal(Auth.getCurrentUser(), null);
  assert.equal(loadDataCalled, false);
});

test('Auth.register does not create an orphan Auth account when availability RPC is missing', async () => {
  let signUpCalled = false;
  global.db = {
    client: {
      async rpc() {
        return { data: null, error: { message: 'Could not find the function public.check_registration_availability' } };
      },
      auth: {
        async signUp() {
          signUpCalled = true;
          return { data: null, error: null };
        }
      }
    }
  };

  await assert.rejects(
    () => Auth.register({
      nama: 'Budi',
      username: 'budi.test',
      email: 'budi.test@example.com',
      password: 'Password123!',
      passwordConfirm: 'Password123!'
    }),
    /Jalankan migrasi SQL 004/
  );
  assert.equal(signUpCalled, false);
});

test('Auth.register translates disabled email signup error', async () => {
  global.db = {
    client: {
      async rpc() {
        return { data: { username_available: true, email_available: true }, error: null };
      },
      auth: {
        async signUp() {
          return { data: null, error: { message: 'Email signups are disabled' } };
        }
      }
    }
  };

  await assert.rejects(
    () => Auth.register({
      nama: 'Budi',
      username: 'budi.test',
      email: 'budi.test@example.com',
      password: 'Password123!',
      passwordConfirm: 'Password123!'
    }),
    /Pendaftaran email dinonaktifkan/
  );
});

test('Auth.register translates Supabase email rate limit error', async () => {
  global.db = {
    client: {
      async rpc() {
        return { data: { username_available: true, email_available: true }, error: null };
      },
      auth: {
        async signUp() {
          return { data: null, error: { message: 'email rate limit exceeded' } };
        }
      }
    }
  };

  await assert.rejects(
    () => Auth.register({
      nama: 'Budi',
      username: 'budi.test',
      email: 'budi.test@example.com',
      password: 'Password123!',
      passwordConfirm: 'Password123!'
    }),
    /Batas pengiriman email Supabase/
  );
});

test('Auth.register rejects duplicate email when identities array is empty', async () => {
  global.db = {
    client: {
      async rpc() {
        return { data: { username_available: true, email_available: true }, error: null };
      },
      auth: {
        async signUp() {
          return { data: { user: { id: 'u-dup', identities: [] }, session: null }, error: null };
        }
      }
    }
  };

  await assert.rejects(
    () => Auth.register({
      nama: 'Budi',
      username: 'budi.baru',
      email: 'budi@thn.co.id',
      password: 'Password123!',
      passwordConfirm: 'Password123!'
    }),
    /Email tersebut sudah terdaftar/
  );
});

test('Auth.register rejects duplicate username before signUp', async () => {
  global.db = {
    client: {
      async rpc(fn) {
        assert.equal(fn, 'check_registration_availability');
        return {
          data: { username_available: false, email_available: true },
          error: null
        };
      }
    }
  };

  await assert.rejects(
    () => Auth.register({
      nama: 'Budi',
      username: 'budi',
      email: 'budi.baru@thn.co.id',
      password: 'Password123!',
      passwordConfirm: 'Password123!'
    }),
    /Username tersebut sudah digunakan/
  );
});

test('Auth.resolveEmailForLogin resolves username via resolve_login_email RPC', async () => {
  global.db = {
    client: {
      async rpc(fn, args) {
        assert.equal(fn, 'resolve_login_email');
        assert.equal(args.p_identifier, 'budi');
        return { data: 'budi@gmail.com', error: null };
      }
    }
  };

  assert.equal(await Auth.resolveEmailForLogin('budi'), 'budi@gmail.com');
  assert.equal(await Auth.resolveEmailForLogin('Budi@Company.co.id'), 'budi@company.co.id');
});

test('Auth.resolveEmailForLogin accepts provisioned accounts using the internal Auth email', async () => {
  global.db = {
    client: {
      async rpc() {
        return { data: 'operator@thn.local', error: null };
      }
    }
  };

  assert.equal(await Auth.resolveEmailForLogin('operator'), 'operator@thn.local');
});

test('Auth.resolveEmailForLogin rejects missing username', async () => {
  global.db = {
    client: {
      async rpc() {
        return { data: null, error: null };
      }
    }
  };

  await assert.rejects(
    () => Auth.resolveEmailForLogin('pengguna.tidakada'),
    /Username tidak ditemukan atau akun belum aktif/
  );
});

test('Auth.resolveEmailForLogin rejects an empty resolved email', async () => {
  global.db = {
    client: {
      async rpc() {
        return { data: '', error: null };
      }
    }
  };

  await assert.rejects(
    () => Auth.resolveEmailForLogin('pengguna.tidakada'),
    /Username tidak ditemukan atau akun belum aktif/
  );
});

test('Auth.requestPasswordReset resolves username before sending reset email', async () => {
  let capturedEmail = null;
  global.db = {
    client: {
      async rpc(fn, args) {
        assert.equal(fn, 'resolve_login_email');
        assert.equal(args.p_identifier, 'budi');
        return { data: 'budi@gmail.com', error: null };
      },
      auth: {
        async resetPasswordForEmail(email, options) {
          capturedEmail = email;
          assert.equal(options.redirectTo, 'http://localhost');
          return { error: null };
        }
      }
    }
  };
  global.window = { location: { origin: 'http://localhost' } };

  assert.equal(await Auth.requestPasswordReset('budi'), true);
  assert.equal(capturedEmail, 'budi@gmail.com');
});
