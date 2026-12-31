import {makeIntegrationsHandler} from '../lib/control/integrations.mjs';
export default makeIntegrationsHandler({getEnv:name=>Netlify.env.get(name)});
export const config={path:'/api/control-integrations',rateLimit:{windowLimit:10,windowSize:60,aggregateBy:['ip','domain']}};
