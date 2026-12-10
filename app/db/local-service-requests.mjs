// Keep the disposable identity and fictional-input restrictions at the existing entrypoint.
import {isDisposablePostgres} from './local-postgres-fixture.mjs';
import {syntheticIds as ids} from '../lib/synthetic-business-store.mjs';
import {createServiceRequestWorkflow} from '../lib/service-request-workflow.mjs';
export function createLocalServiceRequests({db,now=()=>Date.now()}={}){
 if(!isDisposablePostgres(db)||typeof now!=='function')throw TypeError('Verified disposable fixture required');
 return createServiceRequestWorkflow({db,organizationId:ids.org,mode:'disposable',now});
}
