# DeployManager — Node.js / NestJS / Next.js SSR Proxy HTTP Template
server {
    listen      %ip%:%proxy_port%;
    server_name %domain_idn% %alias_idn%;

    location /.well-known/acme-challenge/ {
        root %docroot%;
    }

    include %home%/%user%/conf/web/%domain%/nginx.conf_*;
}
