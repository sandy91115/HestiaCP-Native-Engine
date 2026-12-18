# DeployManager — Static / React / Vite SPA HTTP Template
server {
    listen      %ip%:%proxy_port%;
    server_name %domain_idn% %alias_idn%;
    root        %docroot%;
    index       index.html;

    location ~ /\.(?!well-known).* {
        deny all;
        return 404;
    }

    include %home%/%user%/conf/web/%domain%/nginx.forcessl.conf*;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location ~* \.(js|css|png|jpg|jpeg|gif|ico|svg|woff2?)$ {
        expires 30d;
        add_header Cache-Control "public, immutable";
        try_files $uri =404;
    }

    include %home%/%user%/conf/web/%domain%/nginx.conf_*;
}
