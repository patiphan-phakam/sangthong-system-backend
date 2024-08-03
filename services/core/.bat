@echo off
setlocal

rem Clean
rmdir /s /q node_modules
rmdir /s /q ..\..\libs\prisma\node_modules

rem Install
yarn install --frozen-lock

rem Generate Prisma
yarn prisma generate

endlocal