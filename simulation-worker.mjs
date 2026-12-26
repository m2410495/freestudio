import { parentPort,workerData } from 'node:worker_threads';
import { runSimulation } from './simulation.mjs';
try {parentPort.postMessage({result:runSimulation(workerData.diagram,workerData.settings,workerData.workspace??[])});}
catch(error){parentPort.postMessage({error:error.message,path:error.path});}