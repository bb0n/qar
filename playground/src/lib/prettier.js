import * as prettier from 'prettier/standalone';
import * as babel from 'prettier/plugins/babel';
import * as estree from 'prettier/plugins/estree';

const shared = {
  plugins: [babel, estree],
  singleQuote: true,
  semi: true,
  tabWidth: 2,
  trailingComma: 'es5',
  printWidth: 90,
};

export const formatJs = (code) => prettier.format(code, { ...shared, parser: 'babel' });

export const formatJson = (code) => prettier.format(code, { ...shared, parser: 'json-stringify' });
