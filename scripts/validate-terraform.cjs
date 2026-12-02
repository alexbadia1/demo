const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const fixtures = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'stratus-terraform-'));
const cli = process.env.TERRAFORM_BIN || 'terraform';
const initArguments = process.env.TERRAFORM_PLUGIN_DIR ? ['-plugin-dir=' + process.env.TERRAFORM_PLUGIN_DIR] : [];
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' });

try {
  run(process.execPath, [path.join(__dirname, 'test-terraform.cjs'), fixtures]);
  for (const entry of fs.readdirSync(fixtures, { withFileTypes: true }).filter((item) => item.isDirectory())) {
    const directory = path.resolve(fixtures, entry.name);
    console.log('Validating ' + entry.name);
    if (entry.name.startsWith('preset-')) {
      fs.mkdirSync(path.join(directory, 'build'), { recursive: true });
      fs.writeFileSync(path.join(directory, 'build', 'index.html'), '<h1>Fixture</h1>');
    }
    run(cli, ['-chdir=' + directory, 'init', '-no-color', '-input=false', ...initArguments]);
    run(cli, ['-chdir=' + directory, 'validate', '-no-color']);
  }
  console.log('Fixtures and catalog-coverage.json are in ' + fixtures);
} catch (error) {
  console.error('Terraform fixture verification failed. Fixtures are in ' + fixtures);
  console.error(error.message);
  process.exitCode = 1;
}

