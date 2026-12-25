import {useLocalSearchParams} from 'expo-router';
import {ListScreen} from '../src/components/list';
export default function S(){ const p=useLocalSearchParams<any>(); return <ListScreen title={p.title||'Admin'} path={p.path} empty="Queue is empty" emptySub="Scoped admin role required; the server enforces access."/>; }
