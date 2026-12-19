export function checkBetaPermissionOptions(argv, env) {
  if (argv.includes('--existing-beta-upgrade') || env.DSHM_BETA_EXISTING_UPGRADE === '1') {
    throw new Error('Legacy empty-ACL Beta upgrade mode is unsupported with the current signing profile');
  }
  if (argv.includes('--with-full-disk') || argv.includes('--no-jit-perm')) {
    throw new Error('Fixed permissions: full disk is declared in entry/2in1 source; JIT is required on PC/tablet');
  }
}
