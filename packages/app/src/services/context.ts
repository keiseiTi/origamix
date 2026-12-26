import { createContext, useContext } from 'react';
import { defaultAppServices } from './backend';
export const AppServicesContext = createContext(defaultAppServices);
export const useAppServices = () => useContext(AppServicesContext);
export const useBackendServices = () => useAppServices().backend;
