import { createContext, useContext } from 'react'

/** True inside the shared workspace frame, where pages render their content only. */
export const FrameContext = createContext(false)
export const useInFrame = () => useContext(FrameContext)
