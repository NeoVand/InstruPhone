import { appServer } from './server.js'

appServer(process.argv.includes('--built')).listen(Number(process.env.PORT || 3000), '0.0.0.0')
