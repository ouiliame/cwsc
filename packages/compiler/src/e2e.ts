// Compatibility entry point for the original single-example command.
import { main } from './cli';

const [, , project = 'counter', contract = 'Counter'] = process.argv;
process.exitCode = await main(['build', `../../contracts/examples/${project}/src/${contract}.cws`]);
