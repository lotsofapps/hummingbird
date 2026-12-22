export default {
  '*.{ts,tsx,js,mjs}': [
    'eslint --max-warnings 0 --no-warn-ignored',
    'prettier --write',
  ],
  '*.{json,yaml,yml}': ['prettier --write'],
};
