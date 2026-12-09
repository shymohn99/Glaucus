const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');

async function main(){
    const [bundle,project]=process.argv.slice(2);
    if(!bundle||!project) throw Error('Usage: node run-scratch.cjs path/to/dist/node/scratch-vm.js project.sb3');
    const VM=require(resolve(bundle));
    const vm=new VM();
    try{
        await vm.loadProject(readFileSync(project));
        const stage=vm.runtime.getTargetForStage();
        if(!stage) throw Error('No stage after loading the project');
        vm.start();
        vm.greenFlag();
        const deadline=Date.now()+10000;
        do{
            await new Promise(r=>setTimeout(r,20));
            if(Date.now()>deadline) throw Error('Project exceeded maximum duration');
        }while(vm.runtime.threads.some(thread=>!thread.updateMonitor));
        const output=stage.lookupVariableByNameAndType('output','list');
        console.log(JSON.stringify({implementation:'@scratch/scratch-vm@15.3.0 node distribution',
            stage:stage.getName(),output:output.value},null,2));
    }finally{vm.quit();}
}
main().catch(err=>{console.error(err);process.exitCode=1;});
