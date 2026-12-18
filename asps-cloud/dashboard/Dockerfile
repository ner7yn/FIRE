FROM alpine:3.22 AS commons

RUN mkdir -p /app
WORKDIR /app

FROM commons AS commons_node
RUN apk add --no-cache nodejs npm rsync \
    && rm -rf /var/cache/apk


FROM commons_node AS builder_node
RUN apk add --no-cache build-base nodejs-dev \
    && rm -rf /var/cache/apk

ADD package.json /app/package.json
RUN npm install --legacy-peer-deps


ADD index.html /app/index.html
ADD src/ /app/src
ADD tailwind.config.js /app/tailwind.config.js
ADD vite.config.js /app/vite.config.js
ADD postcss.config.js /app/postcss.config.js

RUN npm run build


FROM nginx:1.29-alpine

# Создаем директорию для кэша и устанавливаем права
RUN mkdir -p /var/cache/nginx && \
    chown -R nginx:nginx /var/cache/nginx

# Копируем основную конфигурацию nginx с настройками кэширования
ADD scripts/nginx.conf /etc/nginx/nginx.conf

# Копируем конфигурацию виртуального хоста
ADD scripts/nginx-default.conf /etc/nginx/conf.d/default.conf


# Копируем собранное приложение
COPY --from=builder_node /app/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]